const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { test } = require('node:test');

test('a changed official SDK archive is refused before extraction or container creation', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'synology-sdk-check-'));
  const source = path.join(directory, 'source');
  const cache = path.join(directory, 'cache');
  const output = path.join(directory, 'output');
  try {
    fs.mkdirSync(path.join(source, 'packaging'), { recursive: true });
    fs.copyFileSync(path.join(__dirname, '../packaging/build-sdk.sh'), path.join(source, 'packaging/build-sdk.sh'));
    fs.mkdirSync(cache);
    fs.writeFileSync(path.join(cache, 'base_env-7.2.txz'), 'not an official archive');
    const git = (...args) => execFileSync('git', args, { cwd: source, stdio: 'pipe' });
    git('init', '-q'); git('add', '.');
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'SDK refusal fixture');
    const result = spawnSync('bash', [path.join(source, 'packaging/build-sdk.sh'), cache, output], { encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Toolkit archive mismatch: base_env-7.2.txz/);
    assert.equal(fs.existsSync(output), false);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
