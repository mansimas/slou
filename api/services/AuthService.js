/**
 * AuthService
 *
 * Lightweight file-backed user registration, login and cookie sessions.
 * Passwords are salted and hashed with Node's built-in crypto.scryptSync.
 */

var fs = require('fs');
var path = require('path');
var crypto = require('crypto');

var USERS_FILE = path.resolve(__dirname, '../../data/users.json');
var SESSIONS_FILE = path.resolve(__dirname, '../../data/sessions.json');
var COOKIE_NAME = 'slou_sid';
var COOKIE_MAX_AGE = 1000 * 60 * 60 * 24 * 30; // 30 days

var users = null;
var sessions = null;

function loadUsers() {
  if (users !== null) { return users; }
  try {
    var parsed = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
    users = Array.isArray(parsed) ? parsed : [];
  } catch (_e) {
    users = [];
  }
  return users;
}

function saveUsers() {
  fs.mkdirSync(path.dirname(USERS_FILE), { recursive: true });
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2), 'utf8');
}

function loadSessions() {
  if (sessions !== null) { return sessions; }
  try {
    var parsed = JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf8'));
    sessions = (parsed && typeof parsed === 'object') ? parsed : {};
  } catch (_e) {
    sessions = {};
  }
  return sessions;
}

function saveSessions() {
  fs.mkdirSync(path.dirname(SESSIONS_FILE), { recursive: true });
  fs.writeFileSync(SESSIONS_FILE, JSON.stringify(sessions), 'utf8');
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function publicUser(u) {
  return { id: u.id, username: u.username, email: u.email };
}

function setCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: COOKIE_MAX_AGE,
    path: '/',
  });
}

module.exports = {

  getUserFromReq: function (req) {
    var token = req.cookies ? req.cookies[COOKIE_NAME] : null;
    if (!token) { return null; }
    var map = loadSessions();
    var userId = map[token];
    if (!userId) { return null; }
    var list = loadUsers();
    var u = list.find(function (item) { return item.id === userId; });
    return u ? publicUser(u) : null;
  },

  register: function (res, emailRaw, usernameRaw, passwordRaw) {
    var email = String(emailRaw || '').trim().toLowerCase();
    var username = String(usernameRaw || '').trim();
    var password = String(passwordRaw || '');

    if (!email || !username || !password) { return { ok: false, code: 'errRequired' }; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { return { ok: false, code: 'errEmail' }; }
    if (username.length < 2 || username.length > 24) { return { ok: false, code: 'errRequired' }; }
    if (password.length < 6) { return { ok: false, code: 'errPassLen' }; }

    var list = loadUsers();
    var lowerUser = username.toLowerCase();
    var exists = list.some(function (u) {
      return u.email.toLowerCase() === email || u.username.toLowerCase() === lowerUser;
    });
    if (exists) { return { ok: false, code: 'errTaken' }; }

    var salt = crypto.randomBytes(16).toString('hex');
    var user = {
      id: crypto.randomBytes(12).toString('hex'),
      email: email,
      username: username,
      salt: salt,
      hash: hashPassword(password, salt),
      createdAt: Date.now(),
    };
    list.push(user);
    saveUsers();

    var token = crypto.randomBytes(24).toString('hex');
    var map = loadSessions();
    map[token] = user.id;
    saveSessions();
    setCookie(res, token);

    return { ok: true, user: publicUser(user) };
  },

  login: function (res, identifierRaw, passwordRaw) {
    var id = String(identifierRaw || '').trim().toLowerCase();
    var password = String(passwordRaw || '');
    if (!id || !password) { return { ok: false, code: 'errRequired' }; }

    var list = loadUsers();
    var user = list.find(function (u) {
      return u.email.toLowerCase() === id || u.username.toLowerCase() === id;
    });
    if (!user) { return { ok: false, code: 'errBadCreds' }; }

    var expected = Buffer.from(user.hash, 'hex');
    var actual = Buffer.from(hashPassword(password, user.salt), 'hex');
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
      return { ok: false, code: 'errBadCreds' };
    }

    var token = crypto.randomBytes(24).toString('hex');
    var map = loadSessions();
    map[token] = user.id;
    saveSessions();
    setCookie(res, token);

    return { ok: true, user: publicUser(user) };
  },

  logout: function (req, res) {
    var token = req.cookies ? req.cookies[COOKIE_NAME] : null;
    if (token) {
      var map = loadSessions();
      if (map[token]) {
        delete map[token];
        saveSessions();
      }
    }
    res.clearCookie(COOKIE_NAME, { path: '/' });
  },

  googleConfig: function (req) {
    var fileCfg = {};
    try {
      fileCfg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../config/secrets.json'), 'utf8')).google || {};
    } catch (_e) {}
    var cfg = (typeof sails !== 'undefined' && sails.config && sails.config.custom && sails.config.custom.google) || {};
    var clientId = fileCfg.clientId || cfg.clientId || process.env.GOOGLE_CLIENT_ID || '';
    var clientSecret = fileCfg.clientSecret || cfg.clientSecret || process.env.GOOGLE_CLIENT_SECRET || '';
    var proto = (req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
    var host = req.headers['x-forwarded-host'] || req.get('host');
    var callbackUrl = fileCfg.callbackUrl || cfg.callbackUrl || process.env.GOOGLE_CALLBACK_URL || (proto + '://' + host + '/auth/google/callback');
    return { clientId: clientId, clientSecret: clientSecret, callbackUrl: callbackUrl };
  },

  loginOrRegisterGoogle: function (res, profile) {
    var email = String(profile.email || '').trim().toLowerCase();
    var googleId = String(profile.sub || '').trim();
    if (!email || !googleId) { return { ok: false }; }

    var list = loadUsers();
    var user = list.find(function (u) {
      return (u.googleId && u.googleId === googleId) || u.email.toLowerCase() === email;
    });

    if (user) {
      if (!user.googleId) {
        user.googleId = googleId;
        saveUsers();
      }
    } else {
      var base = String(profile.given_name || profile.name || email.split('@')[0] || 'User')
        .replace(/\s+/g, ' ').trim().slice(0, 20) || 'User';
      var username = base;
      var n = 2;
      while (list.some(function (u) { return u.username.toLowerCase() === username.toLowerCase(); })) {
        username = base.slice(0, 18) + n;
        n++;
      }
      user = {
        id: crypto.randomBytes(12).toString('hex'),
        email: email,
        username: username,
        googleId: googleId,
        createdAt: Date.now(),
      };
      list.push(user);
      saveUsers();
    }

    var token = crypto.randomBytes(24).toString('hex');
    var map = loadSessions();
    map[token] = user.id;
    saveSessions();
    setCookie(res, token);

    return { ok: true, user: publicUser(user) };
  },

};
