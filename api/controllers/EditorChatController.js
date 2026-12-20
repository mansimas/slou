/**
 * EditorChatController
 *
 * Open public chat room shown above the 3D editor (/editor).
 * Messages are kept in memory and persisted to data/editor-chat.json so they
 * survive server restarts. Anyone can read and post without an account.
 */

var fs = require('fs');
var path = require('path');
var AuthService = require('../services/AuthService');

var FILE = path.resolve(__dirname, '../../data/editor-chat.json');
var MAX_MESSAGES = 200;
var INITIAL_TAIL = 50;
var COOLDOWN_MS = 1500;

var messages = null;
var lastPostByIp = Object.create(null);

function load() {
  if (messages !== null) { return messages; }
  try {
    var raw = fs.readFileSync(FILE, 'utf8');
    var parsed = JSON.parse(raw);
    messages = Array.isArray(parsed) ? parsed.slice(-MAX_MESSAGES) : [];
  } catch (_e) {
    messages = [];
  }
  return messages;
}

function save() {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(messages), 'utf8');
  } catch (err) {
    sails.log.warn('EditorChatController save failed:', err.message);
  }
}

module.exports = {

  poll: function (req, res) {
    var list = load();
    var since = Number(req.param('since')) || 0;
    var out = since > 0
      ? list.filter(function (m) { return m.at > since; })
      : list.slice(-INITIAL_TAIL);
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, messages: out });
  },

  send: function (req, res) {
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

    var authUser = AuthService.getUserFromReq(req);
    var name = authUser
      ? authUser.username
      : (String(req.param('name') || '').replace(/\s+/g, ' ').trim().slice(0, 30) || 'Guest');

    // Ensure strictly increasing timestamps so `since` never skips a message.
    var prevAt = list.length ? list[list.length - 1].at : 0;
    var at = now > prevAt ? now : prevAt + 1;

    var msg = { at: at, name: name, text: text };
    list.push(msg);
    if (list.length > MAX_MESSAGES) {
      list.splice(0, list.length - MAX_MESSAGES);
    }
    lastPostByIp[ip] = now;
    save();
    console.log('[CHAT]', new Date().toISOString(), name + ':', text);

    return res.json({ ok: true, message: msg });
  },

};
