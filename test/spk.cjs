// Real SPK assembly/lifecycle with synthetic signed-manifest and SDK fixtures.
// This check does not claim that the Synology vendor SDK or a physical NAS ran.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { buildSpk } = require('../packaging/build-spk.cjs');
const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'native-spk-check-')));
const digest = `sha256:${'b'.repeat(64)}`, sourceCommit = 'a'.repeat(40);
const manifest = { schemaVersion: 1, component: 'frameleaf-manager', repository: 'Frameleaf/frameleaf-app',
  tag: 'manager-v0.1.0', sourceCommit, image: `ghcr.io/frameleaf/frameleaf-manager@${digest}`,
  buildRun: 'https://github.com/Frameleaf/frameleaf-app/actions/runs/123',
  architectures: ['amd64', 'arm64'].map(architecture => ({ architecture, sourceCommit,
    repository: 'Frameleaf/frameleaf-app', runId: '123', runAttempt: '1', digest,
    configDigest: digest, archiveSha256: 'c'.repeat(64), rootfsDiffIds: [digest], smoke: 'passed' })) };
const request = async () => ({ head_sha: sourceCommit, head_branch: 'master/frameleaf-implementation',
  head_repository: { full_name: manifest.repository }, event: 'workflow_dispatch', status: 'completed',
  conclusion: 'success', path: '.github/workflows/manager.yml', run_attempt: 1 });
const run = (program, args) => {
  assert.equal(program, 'cosign');
  if (args[0] === 'verify') return '[]';
  return JSON.stringify({ payload: Buffer.from(JSON.stringify({
    predicateType: 'https://frameleaf.net/attestations/manager-release/v1',
    subject: [{ name: 'ghcr.io/frameleaf/frameleaf-manager', digest: { sha256: digest.slice(7) } }], predicate: manifest,
  })).toString('base64') });
};
const image = process.env.MANAGER_TEST_IMAGE || 'frameleaf-manager:test';
let statusContainerId;
(async () => {
  const file = path.join(directory, 'manager-manifest.json'), sdk = process.env.DSM_SDK_UI || path.join(directory, 'sdk');
  fs.writeFileSync(file, JSON.stringify(manifest));
  const output = path.join(directory, 'output');
  await assert.rejects(buildSpk(file, sdk, output, '0.1.0-1', { run: () => { throw Error('unsigned'); }, request }), /unsigned/);
  assert(!fs.existsSync(output));
  if (!process.env.DSM_SDK_UI) {
    fs.mkdirSync(sdk);
    fs.writeFileSync(path.join(sdk, 'config'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(__dirname, '../dsm/app.config'), 'utf8')), JSfiles: ['FrameleafManager.js'] }));
    fs.copyFileSync(path.join(__dirname, '../dsm/src/FrameleafManager.js'), path.join(sdk, 'FrameleafManager.js'));
    fs.copyFileSync(path.join(__dirname, '../dsm/style.css'), path.join(sdk, 'style.css'));
  }
  const spk = await buildSpk(file, sdk, output, '0.1.0-1', { run, request });
  const unpack = path.join(directory, 'unpack'); fs.mkdirSync(unpack);
  execFileSync('tar', ['-xf', spk, '-C', unpack]);
  const payload = path.join(unpack, 'payload'); fs.mkdirSync(payload);
  execFileSync('tar', ['-xzf', path.join(unpack, 'package.tgz'), '-C', payload]);
  assert(fs.readFileSync(path.join(unpack, 'INFO'), 'utf8').includes('dsmuidir="ui"'));
  const compose = fs.readFileSync(path.join(payload, 'project/compose.yaml'), 'utf8');
  assert(compose.includes(manifest.image) && compose.includes('MANAGER_FRAME_ORIGIN') && compose.includes('read_only: true'));
  assert(!compose.includes('frameleaf-server') && !compose.includes('latest'));
  assert.equal(fs.readFileSync(path.join(payload, 'manager-ui/app.js'), 'utf8'), fs.readFileSync(path.join(__dirname, '../ui/app.js'), 'utf8'));
  assert(fs.statSync(path.join(unpack, 'scripts/preinst')).mode & 0o111);
  for (const folder of ['manager-state', 'media', 'databases', 'backups']) fs.mkdirSync(path.join(directory, folder));
  fs.mkdirSync(path.join(directory, '@appdata/FrameleafManager'), { recursive: true });
  const script = `set -eu
unset SYNOPKG_PKGDEST
export SYNOPKG_PKGINST_TEMP_DIR=/volume1/unpack/payload SYNOPKG_PKGVAR=/volume1/@appdata/FrameleafManager SYNOPKG_PKGDEST_VOL=/volume1
export wizard_state=/volume1/manager-state wizard_media=/volume1/media wizard_databases=/volume1/databases wizard_backups=/volume1/backups
export wizard_hostname=nas.example wizard_dsm_port=5001 wizard_manager_port=9443
sh /volume1/unpack/scripts/preinst
grep -qx 'UI_HOST=/var/packages/FrameleafManager/target/manager-ui' /volume1/unpack/payload/project/.env
test ! -e /volume1/@appdata/FrameleafManager/manager.env
export SYNOPKG_PKGDEST=/volume1/unpack/payload
sh /volume1/unpack/scripts/postinst
before=$(sha256sum /volume1/unpack/payload/project/.env)
if wizard_manager_port=0 sh /volume1/unpack/scripts/preinst; then exit 1; fi
if wizard_media=/volume1/databases sh /volume1/unpack/scripts/preinst; then exit 1; fi
ln -s /volume1/media /volume1/media-link
if wizard_media=/volume1/media-link sh /volume1/unpack/scripts/preinst; then exit 1; fi
test "$before" = "$(sha256sum /volume1/unpack/payload/project/.env)"
sh /volume1/unpack/scripts/preupgrade
unset SYNOPKG_PKGVAR SYNOPKG_PKGDEST
# DSM's package user must validate, without entering, Manager's private state folder.
chmod 755 /volume1
mkdir -p /volume2/manager-state
chmod 700 /volume2/manager-state
sed -i 's|STATE=/volume1/manager-state|STATE=/volume2/manager-state|' /volume1/@appdata/FrameleafManager/manager.env
chown -R node:node /volume1/unpack/payload/project /volume1/unpack/payload/ui /volume1/@appdata/FrameleafManager
SYNOPKG_PKG_STATUS=UPGRADE su -s /bin/sh node -c 'test ! -x /volume2/manager-state && sh /volume1/unpack/scripts/preinst'
test "$(stat -c %a /volume2/manager-state)" = 700
export SYNOPKG_PKGDEST=/volume1/unpack/payload SYNOPKG_PKGVAR=/volume1/@appdata/FrameleafManager
sh /volume1/unpack/scripts/postupgrade
test -d /volume1/media && test -d /volume1/databases && test -d /volume1/manager-state
cat /volume1/unpack/payload/ui/connect.json`;
  const connection = execFileSync('docker', ['run', '--rm', '--mount', `type=bind,source=${directory},target=/volume1`,
    '--entrypoint', '/bin/sh', image, '-c', script], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.deepEqual(JSON.parse(connection), { managerOrigin: 'https://nas.example:9443', dsmOrigin: 'https://nas.example:5001' });
  const model = JSON.parse(execFileSync('docker', ['compose', '-f', path.join(payload, 'project/compose.yaml'), 'config', '--format', 'json'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
  assert.equal(model.services.manager.user, '0:0', 'DSM must preserve the Manager controller identity instead of substituting the package user');
  assert.deepEqual(model.services.manager.cap_add, ['DAC_OVERRIDE', 'FOWNER'], 'DSM state folders need access and private-mode changes without changing their host owner');
  assert.deepEqual(model.services.manager.cap_drop, ['ALL']);
  assert.deepEqual(model.services.manager.security_opt, ['no-new-privileges:true']);
  statusContainerId = execFileSync('docker', ['create', '--network', 'none', '--read-only', '--cap-drop', 'ALL',
    '--security-opt', 'no-new-privileges:true', '--label', 'com.docker.compose.project=frameleaf-manager',
    '--label', 'com.docker.compose.service=manager', '--label', 'com.docker.compose.oneoff=False',
    '--label', 'com.docker.compose.config-hash=fixture', '--entrypoint', '/bin/sh', image, '-c', 'sleep 600'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  execFileSync('docker', ['start', statusContainerId], { stdio: 'ignore' });
  const status = () => execFileSync('sh', [path.join(unpack, 'scripts/start-stop-status'), 'status'],
    { env: { ...process.env, SYNOPKG_PKGDEST: payload }, stdio: 'ignore' });
  status();
  execFileSync('docker', ['stop', '--time', '1', statusContainerId], { stdio: 'ignore' });
  assert.throws(status, error => error.status === 1);
  const privilege = JSON.parse(fs.readFileSync(path.join(unpack, 'conf/privilege'), 'utf8'));
  assert.equal(privilege.defaults['run-as'], 'package');
  assert.deepEqual(privilege['ctrl-script'], [{ action: 'status', 'run-as': 'root' }]);
  console.log('PASS: authenticated SPK assembly, native UI ownership, Manager-only pinned image, read-only UI, actual preinst/postinst/upgrade scripts, invalid settings refused and host data preserved. Manager trust responses were explicit fixtures. SDK input: ' + (process.env.DSM_SDK_UI ? 'actual vendor output' : 'synthetic fixture'));
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  if (statusContainerId) execFileSync('docker', ['rm', '--force', statusContainerId], { stdio: 'ignore' });
  try { execFileSync('docker', ['run', '--rm', '--mount', `type=bind,source=${directory},target=/fixture`, '--entrypoint', 'rm', image, '-rf', '/fixture/unpack/payload/project/.env', '/fixture/unpack/payload/project/retained.env', '/fixture/unpack/payload/ui/connect.json', '/fixture/@appdata/FrameleafManager/manager.env'], { stdio: 'ignore' }); } catch {}
  fs.rmSync(directory, { recursive: true, force: true });
});
