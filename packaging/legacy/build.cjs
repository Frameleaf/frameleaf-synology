// SPDX-License-Identifier: AGPL-3.0-only
// Compatibility build for the inherited direct-stack SPK. Native Manager packages
// use a separate builder; preserve this source and license for prior installations.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSpk } = require('./build-spk.cjs');
async function build(directory, tag, output, verification = {}) {
  assert(process.env.FRAMELEAF_APP_SOURCE, 'Set FRAMELEAF_APP_SOURCE to the reviewed Frameleaf app checkout');
  const app = path.resolve(process.env.FRAMELEAF_APP_SOURCE);
  const { verifyBundle, verifyNasManifest } = require(path.join(app, '.github/verify-release-bundle.cjs'));
  const release = await verifyBundle(directory, tag, { ...verification, authenticate: true });
  const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'nas-manifest.json'), 'utf8'));
  verifyNasManifest(manifest, release);
  // Existing tests also exercise the shared release bundle and other NAS output.
  await require(path.join(app, 'packaging/nas/build.cjs')).build(directory, tag, output, verification);
  return buildSpk(manifest, path.join(output, 'synology'));
}
if (require.main === module) {
  assert(process.argv.length === 5, 'Usage: node build.cjs release-directory release-tag output-directory');
  build(...process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
}
module.exports = { build };
