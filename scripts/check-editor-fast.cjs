// Fast ~2s sanity check for /editor: EJS render, cache version, and 3D build
// of selected products (default: wallet3, card5, keyfob).
const assert = require('assert/strict');
const models = require('../api/services/EditorModelService');
const { createBuilder } = require('./editor-models.cjs');

async function main() {
  const start = performance.now();
  const version = models.version();
  assert(/^[a-f0-9]{16}$/.test(version), 'valid 16-hex model cache version');
  const { builder } = await createBuilder();
  const targets = process.argv.slice(2);
  const products = targets.length ? targets : ['wallet3', 'card5', 'keyfob'];
  for (const product of products) {
    builder.state.product = product;
    builder.measures.visible = false;
    builder.build();
    assert(builder.fob.children.length > 0, product + ' produced 3D geometry');
    console.log(product, 'ok (' + builder.fob.children.length + ' meshes)');
  }
  console.log('Fast check passed in', ((performance.now() - start) / 1000).toFixed(2) + 's (cache ' + version + ')');
}

main().catch(err => { console.error(err); process.exitCode = 1; });
