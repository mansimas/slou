var fs = require('fs');
var path = require('path');
var zlib = require('zlib');
var models = require('../services/EditorModelService');

module.exports = {
  model: async function (req, res) {
    var version = req.param('version'); var key = req.param('key');
    if (version !== models.version() || !models.variants().some((v) => { return v.key === key; })) {
      return res.status(404).end();
    }
    var file = path.join(models.directory(), key + '.bin.gz');
    try {
      var stat = await fs.promises.stat(file);
      res.set('Cache-Control', 'public, max-age=31536000, immutable');
      res.set('Content-Type', 'application/octet-stream');
      res.set('Vary', 'Accept-Encoding');
      var stream = fs.createReadStream(file);
      stream.on('error', () => { res.destroy(); });
      if (req.acceptsEncodings('gzip')) {
        res.set('Content-Encoding', 'gzip');
        res.set('Content-Length', String(stat.size));
        return stream.pipe(res);
      }
      var unpack = zlib.createGunzip();
      unpack.on('error', () => { res.destroy(); });
      return stream.pipe(unpack).pipe(res);
    } catch (err) {
      if (err.code !== 'ENOENT') { console.error('Editor model read:', err.message); }
      models.ensureWarm();
      // Serve the newest previous cached build of this model (if any) while the
      // new version warms in the background, so the homepage preview never 503s.
      try {
        var cacheRoot = path.resolve(models.directory(), '..');
        var dirs = fs.readdirSync(cacheRoot).filter((name) => { return /^[a-f0-9]{16}$/.test(name) && name !== version; });
        var fallback = null, bestMtime = -1;
        dirs.forEach((d) => {
          var cand = path.join(cacheRoot, d, key + '.bin.gz');
          try {
            var st = fs.statSync(cand);
            if (st.mtimeMs > bestMtime) { bestMtime = st.mtimeMs; fallback = { file: cand, stat: st }; }
          } catch (_e) {}
        });
        if (fallback) {
          res.set('Cache-Control', 'no-store');
          res.set('Content-Type', 'application/octet-stream');
          res.set('Vary', 'Accept-Encoding');
          var fstream = fs.createReadStream(fallback.file);
          fstream.on('error', () => { res.destroy(); });
          if (req.acceptsEncodings('gzip')) {
            res.set('Content-Encoding', 'gzip');
            res.set('Content-Length', String(fallback.stat.size));
            return fstream.pipe(res);
          }
          var funpack = zlib.createGunzip();
          funpack.on('error', () => { res.destroy(); });
          return fstream.pipe(funpack).pipe(res);
        }
      } catch (_e) {}
      res.set('Cache-Control', 'no-store');
      res.set('Retry-After', '1');
      return res.status(503).end();
    }
  },
};
