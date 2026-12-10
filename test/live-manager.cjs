// Disposable Docker Desktop/CI fixture only. No NAS mounts or customer data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const https = require('node:https');
const { execFileSync, spawnSync } = require('node:child_process');
const { chromium } = require('playwright');
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'synology-manager-'));
const name = `synology-manager-test-${process.pid}`;
const image = process.env.MANAGER_TEST_IMAGE || 'frameleaf-manager:test';
const origin = 'https://127.0.0.1:19444';
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const request = (endpoint, body, requestOrigin = origin, forwarded) => new Promise((resolve, reject) => {
  const req = https.request(`${origin}/manager-api/${endpoint}`, { rejectUnauthorized: false,
    method: body ? 'POST' : 'GET', headers: { Origin: requestOrigin, 'Content-Type': 'application/json', ...(forwarded && { 'X-Forwarded-For': forwarded }) } }, response => {
    let text = ''; response.on('data', chunk => text += chunk);
    response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: JSON.parse(text) }));
  }); req.on('error', reject); req.end(body ? JSON.stringify(body) : undefined);
});
let server, browser;
(async () => {
  for (const folder of ['state', 'media', 'backups', 'databases']) fs.mkdirSync(path.join(directory, folder));
  fs.cpSync(path.resolve(__dirname, '../ui'), path.join(directory, 'ui'), { recursive: true });
  fs.writeFileSync(path.join(directory, 'synthetic-private.txt'), 'Disposable synthetic content outside the UI mount.');
  fs.symlinkSync(path.join(directory, 'synthetic-private.txt'), path.join(directory, 'ui/exposed.txt'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-keyout',
    path.join(directory, 'key.pem'), '-out', path.join(directory, 'cert.pem'), '-subj', '/CN=127.0.0.1'], { stdio: 'ignore' });
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '36500', '-keyout',
    path.join(directory, 'ca.key'), '-out', path.join(directory, 'ca.crt'), '-subj', '/CN=Fixture package CA',
    '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign'], { stdio: 'ignore' });
  // Accelerate only the production daily TLS interval inside this disposable fixture.
  fs.writeFileSync(path.join(directory, 'tls-timer-fixture.cjs'), 'const nativeInterval = global.setInterval; global.setInterval = (callback, delay, ...args) => nativeInterval(callback, delay === 86400000 ? 250 : delay, ...args);\n');
  server = https.createServer({ key: fs.readFileSync(path.join(directory, 'key.pem')), cert: fs.readFileSync(path.join(directory, 'cert.pem')) }, (_, response) => {
    response.setHeader('Content-Type', 'text/html');
    response.end(`<iframe title="Manager" src="${origin}" style="width:100%;height:850px"></iframe>`);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const dsmOrigin = `https://127.0.0.1:${server.address().port}`;
  docker('run', '-d', '--name', name, '--user', '0:0', '--cap-drop', 'ALL', '--cap-add', 'DAC_OVERRIDE', '--cap-add', 'FOWNER',
    '--security-opt', 'no-new-privileges:true', '--restart', 'unless-stopped', '--entrypoint', 'flock', '-p', '127.0.0.1:19444:9443',
    '--mount', `type=bind,source=${directory},target=${directory}`,
    '--mount', `type=bind,source=${directory}/ui,target=/run/frameleaf-ui,readonly`,
    '--mount', `type=bind,source=${directory}/ca.crt,target=/run/frameleaf-tls/ca.crt,readonly`,
    '--mount', `type=bind,source=${directory}/ca.key,target=/run/frameleaf-tls/ca.key,readonly`,
    '--mount', `type=bind,source=${path.resolve(__dirname, '../packaging/synology/runtime.cjs')},target=/run/frameleaf-runtime.cjs,readonly`,
    '-e', `MANAGER_DATA=${directory}/state`, '-e', `MANAGER_BACKUP_ROOT=${directory}/backups`,
    '-e', `MANAGER_DATABASE_ROOTS=${directory}/databases`, '-e', `MANAGER_STORAGE_ROOTS=${directory}/media`,
    '-e', `MANAGER_ORIGIN=${origin}`, '-e', `MANAGER_FRAME_ORIGIN=${dsmOrigin}`,
    '-e', 'MANAGER_UI_DIRECTORY=/run/frameleaf-ui', image, '--nonblock', '--no-fork', `${directory}/state/manager.lock`,
    'node', '--require', `${directory}/tls-timer-fixture.cjs`, '/run/frameleaf-runtime.cjs');
  let status;
  for (let i = 0; i < 30; i++) {
    status = await request('status').catch(() => null);
    if (status?.status === 200) break;
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  assert.equal(status?.status, 200);
  assert(status.headers['content-security-policy'].includes(`frame-ancestors ${dsmOrigin};`));
  fs.mkdirSync(path.join(directory, 'invalid-tls'));
  docker('exec', name, 'cp', `${directory}/state/tls.crt`, `${directory}/invalid-tls/tls.crt`);
  docker('exec', name, 'openssl', 'genpkey', '-algorithm', 'RSA', '-pkeyopt', 'rsa_keygen_bits:2048', '-out', `${directory}/invalid-tls/tls.key`);
  assert.throws(() => docker('exec', '-e', `MANAGER_DATA=${directory}/invalid-tls`, name, 'node', '/run/frameleaf-runtime.cjs'),
    error => error.status === 1 && error.stderr.toString().includes('TLS certificate and key do not match'));
  docker('exec', name, 'rm', `${directory}/invalid-tls/tls.key`);
  docker('exec', name, 'ln', '-s', `${directory}/state/tls.key`, `${directory}/invalid-tls/tls.key`);
  assert.throws(() => docker('exec', '-e', `MANAGER_DATA=${directory}/invalid-tls`, name, 'node', '/run/frameleaf-runtime.cjs'),
    error => error.status === 1 && error.stderr.toString().includes('TLS files must be regular files'));
  const exposed = await new Promise((resolve, reject) => {
    https.get(`${origin}/exposed.txt`, { rejectUnauthorized: false }, response => {
      let body = ''; response.on('data', chunk => body += chunk);
      response.on('end', () => resolve({ status: response.statusCode, body }));
    }).on('error', reject);
  });
  assert.equal(exposed.status, 404);
  assert(!exposed.body.includes('Disposable synthetic content'));
  const password = 'disposable fixture administrator password';
  // Manager no longer takes a bootstrap proof; DSM's nginx keeps the claim path to setup.cgi.
  assert.equal((await request('claim', { name: 'Fixture owner', password, proof: 'a'.repeat(64) })).status, 400);
  // Manager trusts only the bridge gateway (DSM's nginx and setup.cgi) for the browser's address.
  assert.equal((await request('claim', { name: 'Fixture owner', password })).body.code, 'claim_proxied_address_unverified');
  assert.equal((await request('claim', { name: 'Fixture owner', password }, origin, '203.0.113.9')).body.code, 'claim_lan_only');
  assert.equal((await request('claim', { name: 'Fixture owner', password }, origin, '192.168.1.20')).status, 201);
  assert.equal((await request('login', { password }, dsmOrigin)).status, 403);
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 1200, height: 900 } });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto(dsmOrigin);
  const frame = page.frameLocator('iframe');
  await frame.getByLabel('Password', { exact: true }).fill(password);
  await frame.getByRole('button', { name: 'Sign in', exact: true }).click();
  await frame.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
  await frame.getByRole('button', { name: 'Server backup', exact: true }).click();
  await frame.getByRole('heading', { name: 'Server backup', exact: true }).waitFor();
  await frame.getByRole('button', { name: 'Storage', exact: true }).click();
  await frame.getByRole('heading', { name: 'Storage', exact: true }).waitFor();
  await frame.getByRole('button', { name: 'Database backups', exact: true }).click();
  await frame.getByRole('heading', { name: 'Database backups', exact: true }).waitFor();
  await frame.getByRole('button', { name: 'Settings', exact: true }).click();
  await frame.getByText('Fixture owner', { exact: true }).waitFor();
  await frame.getByRole('button', { name: 'Sign out', exact: true }).click();
  await frame.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
  assert.deepEqual(errors, []);
  assert.throws(() => docker('exec', name, 'flock', '--nonblock', `${directory}/state/manager.lock`, 'true'), error => error.status === 1);
  const keyBefore = docker('exec', name, 'sha256sum', `${directory}/state/tls.key`);
  const pending = JSON.parse(docker('exec', name, 'node', '--input-type=module', '-e',
    `import { Store } from '/app/manager/build/store.js'; const store = new Store(${JSON.stringify(directory + '/state')}); const operation = store.start('backup', 'native-tls-restart-fixture', { fixture: true }).operation; store.close(); console.log(JSON.stringify(operation));`));
  // Docker activates restart policy only after at least ten seconds of successful runtime.
  await new Promise(resolve => setTimeout(resolve, 11000));
  docker('exec', name, 'openssl', 'x509', '-in', `${directory}/state/tls.crt`, '-signkey', `${directory}/state/tls.key`,
    '-days', '1', '-out', `${directory}/state/near-expiry.crt`);
  docker('exec', name, 'mv', `${directory}/state/near-expiry.crt`, `${directory}/state/tls.crt`);
  let restarted = false;
  for (let i = 0; i < 40; i++) {
    const count = Number(docker('inspect', '--format', '{{.RestartCount}}', name).trim());
    const healthy = await request('status').catch(() => null);
    if (count >= 1 && healthy?.status === 200) { restarted = true; break; }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  assert(restarted, 'Daily TLS maintenance must renew through Docker automatic restart');
  assert.equal(docker('exec', name, 'sha256sum', `${directory}/state/tls.key`), keyBefore);
  docker('exec', name, 'openssl', 'verify', '-CAfile', '/run/frameleaf-tls/ca.crt', '-verify_hostname', '127.0.0.1', '-purpose', 'sslserver', `${directory}/state/tls.crt`);
  const verifiedStatus = await new Promise((resolve, reject) => {
    https.get(`${origin}/manager-api/status`, { ca: fs.readFileSync(path.join(directory, 'ca.crt')) }, response => {
      response.resume(); response.on('end', () => resolve(response.statusCode));
    }).on('error', reject);
  });
  assert.equal(verifiedStatus, 200);
  const recovered = JSON.parse(docker('exec', name, 'node', '--input-type=module', '-e',
    `import { Store } from '/app/manager/build/store.js'; const store = new Store(${JSON.stringify(directory + '/state')}); const operation = store.history().find(value => value.id === ${JSON.stringify(pending.id)}); const active = store.db.prepare('SELECT active FROM operations WHERE id=?').get(operation.id).active; store.close(); console.log(JSON.stringify({ operation, active }));`));
  assert.equal(recovered.operation.state, 'interrupted');
  assert.equal(recovered.operation.error, 'operation_interrupted');
  assert.equal(recovered.active, 1, 'Interrupted operation must retain durable ownership');
  await page.reload();
  await frame.getByLabel('Password', { exact: true }).fill(password);
  await frame.getByRole('button', { name: 'Sign in', exact: true }).click();
  await frame.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
  console.log('PASS: read-only private UI, symlink escape refused, real HTTPS claim, strict-cookie sign in inside an allowed HTTPS frame, parent-origin POST refusal and sign out; automatic TLS renewal with verified CA, retained key/admin and durable interrupted-operation ownership.');
})().catch(error => {
  console.error(error);
  try {
    const logs = spawnSync('docker', ['logs', '--tail', '30', name], { encoding: 'utf8' });
    console.error(logs.stdout, logs.stderr);
    console.error(docker('inspect', '--format', '{{json .State}} {{.RestartCount}}', name));
  } catch {}
  process.exitCode = 1;
}).finally(async () => {
  await browser?.close(); server?.close();
  try { docker('rm', '-f', name); } catch {}
  try { docker('run', '--rm', '--mount', `type=bind,source=${directory},target=/fixture`, '--entrypoint', 'rm', image, '-rf', '/fixture/state', '/fixture/invalid-tls'); } catch {}
  fs.rmSync(directory, { recursive: true, force: true });
});
