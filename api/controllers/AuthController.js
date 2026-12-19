/**
 * AuthController
 *
 * JSON endpoints for the top-right Login / Register UI (views/partials/auth.ejs).
 */

var crypto = require('crypto');
var AuthService = require('../services/AuthService');

function safeReturnPath(req) {
  var ref = req.get('Referer') || '';
  try {
    var u = new URL(ref);
    return (u.pathname || '/') + (u.search || '');
  } catch (_e) {
    return '/';
  }
}

function msg(res, code) {
  var a = (res.locals.t && res.locals.t.auth) || {};
  return a[code] || 'Error';
}

module.exports = {

  register: function (req, res) {
    var result = AuthService.register(
      res,
      req.param('email'),
      req.param('username'),
      req.param('password')
    );
    if (!result.ok) {
      return res.json({ ok: false, error: msg(res, result.code) });
    }
    return res.json({ ok: true, user: result.user });
  },

  login: function (req, res) {
    var result = AuthService.login(
      res,
      req.param('identifier'),
      req.param('password')
    );
    if (!result.ok) {
      return res.json({ ok: false, error: msg(res, result.code) });
    }
    return res.json({ ok: true, user: result.user });
  },

  logout: function (req, res) {
    AuthService.logout(req, res);
    return res.json({ ok: true });
  },

  google: function (req, res) {
    var g = AuthService.googleConfig(req);
    if (!g.clientId || !g.clientSecret) {
      return res.status(503).send('Google login is not configured yet (set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET).');
    }
    var state = crypto.randomBytes(16).toString('hex');
    var returnTo = safeReturnPath(req);
    res.cookie('slou_gstate', JSON.stringify({ state: state, returnTo: returnTo }), {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 1000 * 60 * 10,
      path: '/',
    });
    var params = new URLSearchParams({
      client_id: g.clientId,
      redirect_uri: g.callbackUrl,
      response_type: 'code',
      scope: 'openid email profile',
      state: state,
      prompt: 'select_account',
    });
    return res.redirect('https://accounts.google.com/o/oauth2/v2/auth?' + params.toString());
  },

  googleCallback: async function (req, res) {
    var g = AuthService.googleConfig(req);
    var saved = {};
    try { saved = JSON.parse((req.cookies && req.cookies.slou_gstate) || '{}'); } catch (_e) {}
    res.clearCookie('slou_gstate', { path: '/' });
    var returnTo = (saved.returnTo && saved.returnTo.charAt(0) === '/') ? saved.returnTo : '/';

    var code = req.param('code');
    var state = req.param('state');
    if (!code || !state || state !== saved.state || !g.clientId || !g.clientSecret) {
      return res.redirect(returnTo);
    }

    try {
      var tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code: code,
          client_id: g.clientId,
          client_secret: g.clientSecret,
          redirect_uri: g.callbackUrl,
          grant_type: 'authorization_code',
        }),
      });
      var tokenData = await tokenRes.json();
      if (!tokenData.access_token) { return res.redirect(returnTo); }

      var infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: 'Bearer ' + tokenData.access_token },
      });
      var profile = await infoRes.json();
      AuthService.loginOrRegisterGoogle(res, profile);
    } catch (err) {
      sails.log.warn('Google OAuth callback failed:', err.message);
    }
    return res.redirect(returnTo);
  },

};
