// Disposable Docker Desktop/CI fixture only. No NAS mounts or customer data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const https = require('node:https');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'synology-manager-'));
const name = `synology-manager-test-${process.pid}`;
const image = process.env.MANAGER_TEST_IMAGE || 'frameleaf-manager:test';
const origin = 'https://127.0.0.1:19444';
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const request = (endpoint, body, requestOrigin = origin) => new Promise((resolve, reject) => {
  const req = https.request(`${origin}/manager-api/${endpoint}`, { rejectUnauthorized: false,
    method: body ? 'POST' : 'GET', headers: { Origin: requestOrigin, 'Content-Type': 'application/json' } }, response => {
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
  server = https.createServer({ key: fs.readFileSync(path.join(directory, 'key.pem')), cert: fs.readFileSync(path.join(directory, 'cert.pem')) }, (_, response) => {
    response.setHeader('Content-Type', 'text/html');
    response.end(`<iframe title="Manager" src="${origin}" style="width:100%;height:850px"></iframe>`);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const dsmOrigin = `https://127.0.0.1:${server.address().port}`;
  docker('run', '-d', '--name', name, '-p', '127.0.0.1:19444:9443',
    '--mount', `type=bind,source=${directory},target=${directory}`,
    '--mount', `type=bind,source=${directory}/ui,target=/run/frameleaf-ui,readonly`,
    '-e', `MANAGER_DATA=${directory}/state`, '-e', `MANAGER_BACKUP_ROOT=${directory}/backups`,
    '-e', `MANAGER_DATABASE_ROOTS=${directory}/databases`, '-e', `MANAGER_STORAGE_ROOTS=${directory}/media`,
    '-e', `MANAGER_ORIGIN=${origin}`, '-e', `MANAGER_FRAME_ORIGIN=${dsmOrigin}`,
    '-e', 'MANAGER_UI_DIRECTORY=/run/frameleaf-ui', image);
  let status;
  for (let i = 0; i < 30; i++) {
    status = await request('status').catch(() => null);
    if (status?.status === 200) break;
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  assert.equal(status?.status, 200);
  assert(status.headers['content-security-policy'].includes(`frame-ancestors ${dsmOrigin};`));
  const exposed = await new Promise((resolve, reject) => {
    https.get(`${origin}/exposed.txt`, { rejectUnauthorized: false }, response => {
      let body = ''; response.on('data', chunk => body += chunk);
      response.on('end', () => resolve({ status: response.statusCode, body }));
    }).on('error', reject);
  });
  assert.equal(exposed.status, 404);
  assert(!exposed.body.includes('Disposable synthetic content'));
  const password = 'disposable fixture administrator password';
  const proof = docker('exec', name, 'cat', `${directory}/state/claim-key`).trim();
  assert.equal((await request('claim', { name: 'Fixture owner', password, proof })).status, 201);
  assert.equal((await request('login', { password }, dsmOrigin)).status, 403);
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 1200, height: 900 } });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto(dsmOrigin);
  const frame = page.frameLocator('iframe');
  await frame.getByLabel('Password', { exact: true }).fill(password);
  await frame.getByRole('button', { name: 'Sign in', exact: true }).click();
  await frame.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
  await frame.getByRole('button', { name: 'Settings', exact: true }).click();
  await frame.getByText('Fixture owner', { exact: true }).waitFor();
  await frame.getByRole('button', { name: 'Sign out', exact: true }).click();
  await frame.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS: read-only private UI, symlink escape refused, real HTTPS claim, strict-cookie sign in inside an allowed HTTPS frame, parent-origin POST refusal and sign out.');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await browser?.close(); server?.close();
  try { docker('rm', '-f', name); } catch {}
  try { docker('run', '--rm', '--mount', `type=bind,source=${directory},target=/fixture`, '--entrypoint', 'rm', image, '-rf', '/fixture/state'); } catch {}
  fs.rmSync(directory, { recursive: true, force: true });
});
