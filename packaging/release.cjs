const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { buildSpk } = require('./build-spk.cjs');
const REPOSITORY = 'frameleaf-internal/frameleaf-synology';

function assertPrivateRepository(repository) {
  assert.equal(repository.full_name, REPOSITORY);
  assert.equal(repository.private, true, 'DSM publication requires the private Frameleaf product repository');
}
async function release(manifestFile, sdkUi, version) {
  const root = path.resolve(__dirname, '..');
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  const gh = (...args) => execFileSync('gh', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.equal(git('remote', 'get-url', 'frameleaf'), `https://github.com/${REPOSITORY}.git`);
  assert.equal(git('status', '--porcelain'), '', 'Commit and review the source before releasing');
  assert.equal(git('branch', '--show-current'), 'main');
  const sha = git('rev-parse', 'HEAD');
  assert.match(sha, /^[a-f0-9]{40}$/);
  assert.equal(fs.readFileSync(path.join(sdkUi, 'source-commit'), 'utf8').trim(), sha,
    'Native SDK output must be built from this exact private source commit');
  assert.match(version, new RegExp(`^${require('../package.json').version.replaceAll('.', '\\.')}\-[1-9][0-9]*$`));
  assertPrivateRepository(JSON.parse(gh('api', `repos/${REPOSITORY}`)));
  const output = path.join(root, 'dist', version);
  const spk = await buildSpk(manifestFile, sdkUi, output, version);
  const checksum = crypto.createHash('sha256').update(fs.readFileSync(spk)).digest('hex');
  const sums = path.join(output, 'SHA256SUMS');
  fs.writeFileSync(sums, `${checksum}  ${path.basename(spk)}\n`);
  assert.equal(git('rev-parse', 'HEAD'), sha);
  assert.equal(git('status', '--porcelain'), '');
  assertPrivateRepository(JSON.parse(gh('api', `repos/${REPOSITORY}`)));
  const notes = path.join(output, 'release-notes.md');
  fs.writeFileSync(notes, `Frameleaf's original native Synology DSM application ${version}.\nSource: ${sha}.\nConsumes separately authenticated Frameleaf Manager; original media and database locations are preserved.\n`);
  gh('release', 'create', `synology-v${version}`, spk, sums, '--repo', REPOSITORY, '--target', sha,
    '--title', `Frameleaf for Synology ${version}`, '--notes-file', notes, '--latest');
  console.log(`Published private Synology release synology-v${version}`);
}
module.exports = { assertPrivateRepository };
if (require.main === module) {
  assert(process.argv.length === 5, 'Usage: node packaging/release.cjs manager-manifest.json generated-sdk-ui version');
  release(...process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
}
