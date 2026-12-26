/**
 * EditorChatController
 *
 * Open public chat room shown above the 3D editor (/editor).
 * Messages are kept in memory and persisted to data/editor-chat.json so they
 * survive server restarts. Anyone can read and post without an account.
 *
 * Player-typed messages pass through ChatModerationService (DeepSeek) when
 * DEEPSEEK_API_KEY is configured: toxic or nonsense lines are rejected before
 * storage, and clean messages are translated into all 7 SLOU locales. Fails
 * open if the key is absent or DeepSeek is unavailable.
 */

var fs = require('fs');
var path = require('path');
var AuthService = require('../services/AuthService');
var ChatModerationService = require('../services/ChatModerationService');

var FILE = path.resolve(__dirname, '../../data/editor-chat.json');
var MAX_MESSAGES = 200;
var INITIAL_TAIL = 50;
var COOLDOWN_MS = 1500;

var messages = null;
var lastPostByIp = Object.create(null);
var backfillRunning = false;

function load() {
  if (messages !== null) { return messages; }
  try {
    var raw = fs.readFileSync(FILE, 'utf8');
    var parsed = JSON.parse(raw);
    messages = Array.isArray(parsed) ? parsed.slice(-MAX_MESSAGES) : [];
  } catch (unusedErr) {
    messages = [];
  }
  return messages;
}

function save() {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    var tmp = FILE + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(messages), 'utf8');
    fs.renameSync(tmp, FILE);
  } catch (err) {
    sails.log.warn('EditorChatController save failed:', err.message);
  }
}

function formatForLocale(msg, locale) {
  var text = ChatModerationService.textFor(msg, locale);
  var out = { at: msg.at, name: msg.name, text: text };
  if (msg.text && text !== msg.text) {
    out.orig = msg.text;
  }
  return out;
}

function buildContext(list, endIndex) {
  var end = typeof endIndex === 'number' ? endIndex : list.length;
  var start = Math.max(0, end - ChatModerationService.CONTEXT_LINES);
  return list.slice(start, end).map(function toContext(m) {
    var enText = m.translations && typeof m.translations.en === 'string' && m.translations.en
      ? m.translations.en
      : m.text;
    return { name: m.name, text: enText };
  });
}

// Translates any existing messages in data/editor-chat.json that are missing
// translations for all 7 locales. Runs in-process against the shared `messages`
// array so live sends never overwrite its progress.
async function backfillTranslations() {
  if (backfillRunning || !ChatModerationService.hasApiKey()) {
    return;
  }
  var list = load();
  var pending = list.filter(function needsTranslation(m) {
    return m && typeof m.text === 'string' && m.text.trim() && !ChatModerationService.hasAllLocales(m);
  });
  if (!pending.length) {
    return;
  }

  backfillRunning = true;
  var translated = 0;
  var skipped = 0;
  var totalCost = 0;
  var stopped = false;

  try {
    Log.chatModeration('[backfill] translating ' + pending.length + ' existing message(s)');
    for (var i = 0; i < pending.length; i++) {
      if (ChatModerationService.isUnavailable()) {
        stopped = true;
        break;
      }
      var msg = pending[i];
      if (ChatModerationService.hasAllLocales(msg)) {
        continue;
      }
      var idx = list.indexOf(msg);
      if (idx < 0) {
        continue;
      }
      var mod = await ChatModerationService.moderate(
        msg.name,
        msg.text,
        buildContext(list, idx),
        { skipModeration: true }
      );
      totalCost += mod.cost || 0;
      if (mod.verdict === 'ok' && mod.translations) {
        if (list.indexOf(msg) >= 0) {
          msg.lang = mod.lang || '';
          msg.translations = mod.translations;
          translated++;
          save();
        }
      } else if (mod.verdict === 'unavailable') {
        stopped = true;
        break;
      } else {
        skipped++;
      }
    }
    Log.chatModeration(
      '[backfill] ' + (stopped ? 'STOPPED EARLY (DeepSeek unavailable)' : 'done') +
      ': ' + translated + '/' + pending.length + ' translated' +
      (skipped ? ', ' + skipped + ' left untranslated' : '') +
      ', $' + totalCost.toFixed(6)
    );
  } finally {
    backfillRunning = false;
  }
}

module.exports = {

  poll: function (req, res) {
    var list = load();
    var locale = (res.locals && res.locals.locale) || 'lt';
    var since = Number(req.param('since')) || 0;
    var rows = since > 0
      ? list.filter(function after(m) { return m.at > since; })
      : list.slice(-INITIAL_TAIL);
    var out = rows.map(function localize(m) { return formatForLocale(m, locale); });
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, messages: out });
  },

  send: async function (req, res) {
    var list = load();
    var ip = String(req.ip || req.headers['x-forwarded-for'] || 'local');
    var now = Date.now();
    if (lastPostByIp[ip] && now - lastPostByIp[ip] < COOLDOWN_MS) {
      return res.json({ ok: false, error: 'Too fast.' });
    }

    var text = String(req.param('text') || '').replace(/\s+/g, ' ').trim();
    if (!text) {
      return res.json({ ok: false, error: 'Empty message.' });
    }
    if (text.length > 400) {
      text = text.slice(0, 400);
    }

    // Reserve cooldown before awaiting DeepSeek so parallel POSTs cannot bypass it.
    lastPostByIp[ip] = now;

    var authUser = AuthService.getUserFromReq(req);
    var name = authUser
      ? authUser.username
      : (String(req.param('name') || '').replace(/\s+/g, ' ').trim().slice(0, 30) || 'Guest');

    var locale = (res.locals && res.locals.locale) || 'lt';
    var chatCopy = (res.locals && res.locals.t && res.locals.t.editorChat) || {};

    var mod = await ChatModerationService.moderate(name, text, buildContext(list));
    if (mod.verdict === 'toxic') {
      return res.json({
        ok: false,
        rejected: 'toxic',
        error: chatCopy.rejectedToxic || 'Message not sent: please keep chat respectful.',
      });
    }
    if (mod.verdict === 'nonsense') {
      return res.json({
        ok: false,
        rejected: 'nonsense',
        error: chatCopy.rejectedNonsense || 'Message not sent: please write a meaningful message.',
      });
    }

    // Ensure strictly increasing timestamps so `since` never skips a message.
    var prevAt = list.length ? list[list.length - 1].at : 0;
    var stamped = Date.now();
    var at = stamped > prevAt ? stamped : prevAt + 1;

    var msg = { at: at, name: name, text: text };
    if (mod.verdict === 'ok' && mod.translations) {
      msg.lang = mod.lang || '';
      msg.translations = mod.translations;
    }

    list.push(msg);
    if (list.length > MAX_MESSAGES) {
      list.splice(0, list.length - MAX_MESSAGES);
    }
    save();
    console.log('[CHAT]', new Date().toISOString(), name + ':', text);

    return res.json({ ok: true, message: formatForLocale(msg, locale) });
  },

  backfillTranslations: backfillTranslations,

};
