/**
 * Seed Function
 * (sails.config.bootstrap)
 *
 * A function that runs just before your Sails app gets lifted.
 * > Need more flexibility?  You can also create a hook.
 *
 * For more information on seeding your app with fake data, check out:
 * https://sailsjs.com/config/bootstrap
 */

var fs = require('fs');
var path = require('path');

// Minimal .env loader (no dotenv dependency). Loads .env from the app root
// without overriding variables already present in process.env.
function loadEnvFile() {
  var raw;
  try {
    raw = fs.readFileSync(path.join(process.cwd(), '.env'), 'utf8');
  } catch (unusedErr) {
    return;
  }
  var lines = raw.split(/\r?\n/);
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].trim();
    if (!line || line[0] === '#') { continue; }
    if (line.indexOf('export ') === 0) { line = line.slice(7).trim(); }
    var eq = line.indexOf('=');
    if (eq < 1) { continue; }
    var key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || process.env[key] !== undefined) { continue; }
    var val = line.slice(eq + 1).trim();
    if (val.length >= 2 && ((val[0] === '"' && val[val.length - 1] === '"') || (val[0] === '\'' && val[val.length - 1] === '\''))) {
      val = val.slice(1, -1);
    }
    process.env[key] = val;
  }
}

module.exports.bootstrap = async function() {

  loadEnvFile();

  // "lifted on Master", the same line matchess prints, so a start is visibly
  // a start. Printed on 'lifted' — after the port is bound, not merely when
  // bootstrap runs — so seeing it means the site really answers. console.log
  // rather than sails.log so no log level can hide it.
  sails.on('lifted', function () {
    console.log('lifted on Master  ->  http://localhost:' + sails.config.port);
    require('../api/services/EditorModelService').ensureWarm();
    require('../api/controllers/EditorChatController').backfillTranslations()
      .catch(function onBackfillErr(err) {
        Log.err('EditorChatController.backfillTranslations failed', err && err.message);
      });
  });

};
