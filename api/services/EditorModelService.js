// Generic catalogue geometry only. Customer choices, initials and calibration
// are never written here. One background worker warms files after a deployment.
var fs = require('fs');
var path = require('path');
var crypto = require('crypto');
var Worker = require('worker_threads').Worker;
var root = path.resolve(__dirname, '../..');
var version;
var worker;

function getVersion() {
  if (!version) {
    var hash = crypto.createHash('sha256');
    [
      'assets/js/editor-model-codec.mjs',
      'scripts/editor-models.cjs',
      'api/services/EditorModelService.js',
      'views/partials/editor/constants.ejs',
      'views/partials/editor/geometry-core.ejs',
      'views/partials/editor/geometry-products.ejs',
      'views/partials/editor/build.ejs',
      'package.json',
    ].forEach((name) => {
      var full = path.join(root, name);
      if (fs.existsSync(full)) { hash.update(name); hash.update(fs.readFileSync(full)); }
    });
    function hashDir(dir) {
      if (!fs.existsSync(dir)) { return; }
      fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).forEach((entry) => {
        var full = path.join(dir, entry.name);
        if (entry.isDirectory()) { hashDir(full); }
        else { hash.update(path.relative(root, full)); hash.update(fs.readFileSync(full)); }
      });
    }
    hashDir(path.join(root, 'views/partials/editor/build'));
    version = hash.digest('hex').slice(0, 16);
  }
  return version;
}

function variants() {
  var list = [];
  function add(product, shape, slot, flat) {
    list.push({ product: product, shape: shape || 'arch', slot: slot || 'curved', cardSlot: product === 'card' ? (slot || 'slanted') : 'slanted', card3Slot: product === 'card3' ? slot : 'curved', flat: !!flat,
      key: product === 'card' && slot === 'swoop' ? 'card-swoop-fluid-open' :
        product === 'card' && slot === 'ocean' ? 'card-ocean-down-r-open' :
        product === 'card' && slot === 'diag' ? 'card-diag-round-open' :
        product === 'card3' && slot === 'curved' ? 'card3-curved-shallow-open' :
        product === 'card3' && slot === 'v' ? 'card3-v-rounded-bottom-open' :
        product === 'card3' && slot === 'u' ? 'card3-u-fold-hole-fillets-open' :
        product === 'wallet' ? 'wallet-slot-stamp-' + slot + '-' + (flat ? 'flat' : 'open') :
        product === 'wallet2' && slot === 'straight' ? 'wallet2-straight-lowered-lining-' + (flat ? 'flat' : 'open') :
        product === 'wallet2' && slot === 'slanted' ? 'wallet2-slanted-rounded-lining-' + (flat ? 'flat' : 'open') :
        product === 'wallet2' ? 'wallet2-draped-card-' + slot + '-' + (flat ? 'flat' : 'open') :
        product + '-' + (product === 'keyfob' ? shape : (product === 'wallet' || product === 'wallet2') ? slot : product === 'card' ? (slot === 'slanted' ? 'default' : slot) : product === 'card3' ? slot : 'default') + '-' + (flat ? 'flat' : 'open') });
  }
  // Homepage preview first so it's ready immediately after deploy, then the heaviest default.
  add('card');
  add('wallet2', null, 'curved');
  ['keyfob', 'keyfob2', 'card', 'card2', 'card3', 'wallet', 'wallet2'].forEach((product) => {
    if (product === 'keyfob') { ['arch', 'rect', 'point'].forEach((shape) => { add(product, shape); }); }
    else if (product === 'card') { ['slanted', 'wave', 'swoop', 'diag', 'ocean'].forEach((slot) => { add(product, null, slot); }); }
    else if (product === 'card3') { ['curved', 'straight', 'u', 'v', 'diagonal'].forEach((slot) => { add(product, null, slot); }); }
    else if (product === 'wallet' || product === 'wallet2') {
      ['curved', 'straight', 'slanted', 'sloped'].forEach((slot) => {
        if (product !== 'wallet2' || slot !== 'curved') { add(product, null, slot); }
        add(product, null, slot, true);
      });
    } else { add(product); }
  });
  return list;
}

function directory() { return path.join(root, 'data/editor-models', getVersion()); }
function ensureWarm() {
  if (worker || fs.existsSync(path.join(directory(), 'ready'))) { return; }
  worker = new Worker(path.join(root, 'scripts/editor-models.cjs'), { workerData: { directory: directory() } });
  worker.on('error', (err) => { console.error('Editor model warmup:', err.message); });
  worker.on('exit', () => { worker = null; });
  worker.unref();
}

module.exports = { version: getVersion, variants: variants, directory: directory, ensureWarm: ensureWarm };
