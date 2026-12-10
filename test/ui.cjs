const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');
const calls = [];
let containerServices = { 'frameleaf-server': { environment: { TZ: 'America/Edmonton' }, mounts: [] } };
let sourceSettings = { ffmpeg: { crf: 23 } };
let signedIn = false, running = true, unlocked = false, claimed = true, unavailable = false, autoUpdate = true;
let blockReview = false;
let installation = { name: 'Home library', ml: true, release: 'frameleaf-v3.1.0-1', databasePath: '/volume1/docker/databases/new', mounts: [{ source: '/volume1/photos', target: '/data', readOnly: false }] };
const server = http.createServer(async (request, response) => {
  if (request.url === '/webman/3rdparty/FrameleafManager/setup.cgi') {
    let raw = ''; for await (const chunk of request) raw += chunk;
    const input = JSON.parse(raw);
    calls.push({ endpoint: 'dsm-setup', input, dsmToken: request.headers['x-syno-token'] });
    claimed = true; signedIn = true;
    response.writeHead(201, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ csrf: 'fixture-csrf' })); return;
  }
  if (!request.url.startsWith('/frameleaf-manager/')) { response.writeHead(404); response.end(); return; }
  request.url = request.url.slice('/frameleaf-manager'.length);
  if (!request.url.startsWith('/manager-api/')) {
    const names = new Map([['/', 'index.html'], ['/app.js', 'app.js'], ['/style.css', 'style.css'], ['/assets/frameleaf-logo-light.svg', 'assets/frameleaf-logo-light.svg']]);
    const name = names.get(request.url);
    if (!name) { response.writeHead(404); response.end(); return; }
    response.setHeader('Content-Type', name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : name.endsWith('.svg') ? 'image/svg+xml' : 'text/html');
    response.end(fs.readFileSync(path.join(__dirname, '../ui', name))); return;
  }
  const endpoint = request.url.slice('/manager-api/'.length);
  let raw = ''; for await (const chunk of request) raw += chunk;
  const input = raw ? JSON.parse(raw) : undefined;
  calls.push({ endpoint, input, dsmToken: request.headers['x-syno-token'] });
  const reply = (body, status = 200) => { response.writeHead(status, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(body)); };
  if (endpoint === 'status') { reply(unavailable ? { code: 'fixture_offline' } : { claimed }, unavailable ? 503 : 200); return; }
  if (endpoint === 'login') { signedIn = true; reply({ csrf: 'fixture-csrf' }); return; }
  if (!signedIn) { reply({ code: 'sign_in_required' }, 401); return; }
  if (request.method === 'POST' && request.headers['x-csrf-token'] !== 'fixture-csrf') { reply({ code: 'invalid_csrf' }, 403); return; }
  if (endpoint === 'dashboard') { reply({ csrf: 'fixture-csrf', installation, autoUpdate, rollback: installation ? { available: true, previous: 'frameleaf-v3.0.0-1', until: '2026-12-20T00:00:00Z' } : null, administrator: { name: 'Owner <script>window.leak=true</script>' }, managerOrigin: base, backupRoot: '/volume1/backups', host: { name: 'diskstation', available: true, acceleration: 'openvino' }, installations: [{ name: 'Home library', current: true, running: true, appPort: 2283, managerUrl: null }, { name: 'Family <b>archive</b>', current: false, running: false, appPort: 2290, managerUrl: null }], suggestedPort: 2291, appUrl: base.replace(/:\d+$/, ':2283'), services: [{ id: 'a'.repeat(64), service: 'server', running, health: 'unknown' }], operations: [], storageRoots: ['/volume1/photos'], databaseStorage: { suggestedPath: '/volume1/docker/databases' }, summary: { assets: 42, users: 1, albums: 2 } }); return; }
  if (endpoint === 'storage') { reply([{ path: '/volume1/photos', totalBytes: 1024 ** 4, availableBytes: 1024 ** 3 }]); return; }
  if (endpoint === 'releases') { reply([{ tag: 'frameleaf-v3.1.0-1' }, { tag: 'frameleaf-v3.1.0-2' }]); return; }
  if (endpoint === 'control') { running = input.action !== 'stop'; reply({ id: 'fixture-operation' }); return; }
  if (endpoint === 'logs') { reply({ logs: 'sanitized log <script>window.leak=true</script>' }); return; }
  if (endpoint === 'diagnostics') { reply({ checks: [{ name: 'Docker', ok: true, detail: 'Connected' }] }); return; }
  if (endpoint === 'auto-update') { autoUpdate = input.enabled; reply({ enabled: autoUpdate }); return; }
  if (endpoint === 'review-rollback') { reply({ id: 'rollback-review', release: 'frameleaf-v3.0.0-1', recovery: 'Database only' }); return; }
  if (endpoint === 'rollback') { reply({ id: 'fixture-operation' }); return; }
  if (endpoint === 'backup-status') { reply({ unlocked }); return; }
  if (endpoint === 'unlock-backups') { unlocked = true; reply({ unlocked }); return; }
  if (endpoint === 'backups') { reply([{ id: 'b'.repeat(64), time: '2026-10-07T12:00:00Z' }]); return; }
  if (endpoint === 'review-restore') { reply({ id: 'restore-review', port: 3434, release: 'frameleaf-v3.1.0-1', mediaIncluded: false, replacesInstallation: true, databaseStorage: { root: input.databaseRoot } }); return; }
  if (endpoint === 'review') { reply(blockReview ? { ready: false, checks: [{ id: 'port', status: 'problem', code: 'port_in_use', detail: 'Port 2283 is busy' }] } : { ready: true, id: 'install-review', tag: input.tag, port: input.port, ml: input.ml, databaseStorage: { root: input.databaseRoot }, recovery: 'Database only' }); return; }
  if (endpoint === 'install') { reply({ id: 'fixture-operation' }); return; }
  if (endpoint === 'review-update') { reply({ id: 'update-review', from: 'frameleaf-v3.1.0-1', to: input.tag, recovery: 'Database only' }); return; }
  if (endpoint === 'restore' || endpoint === 'update') { reply({ id: 'fixture-operation' }); return; }
  if (endpoint === 'container-settings') { if (input) { containerServices = input.services; reply({ id: 'fixture-operation' }); } else reply({ services: containerServices }); return; }
  if (endpoint === 'sources') { reply({ sources: [{ id: 'c'.repeat(64), project: 'immich', version: 'v2.1.0', unsupportedSettings: ['oauth'] }], existingServers: [{ id: 'd'.repeat(64), project: 'frameleaf', product: 'Frameleaf', version: 'v3.1.0-1', port: 2283, ml: true, summary: { assets: 150, users: 2, albums: 4 }, mounts: [{ source: '/volume1/photos', target: '/data', readOnly: false }] }], refused: [] }); return; }
  if (endpoint === 'source-settings') { if (input.settings !== undefined) sourceSettings = input.settings ?? { ffmpeg: { crf: 23 } }; reply({ settings: sourceSettings, source: { unsupportedSettings: input.settings === undefined ? ['oauth'] : [] } }); return; }
  if (endpoint === 'logout') { signedIn = false; reply({ signedOut: true }); return; }
  reply({ code: 'fixture_endpoint_not_implemented' }, 400);
});
let base;
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
    await page.addInitScript(() => { window._S = key => key === 'SynoToken' ? 'fixture-dsm-csrf' : ''; });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + '/frameleaf-manager/');
    await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
    assert.equal(await page.locator('#connection').textContent(), 'Sign in required');
    await page.getByLabel('Password', { exact: true }).fill('fixture administrator password');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
    await page.getByText('Intel GPU', { exact: true }).waitFor();
    await page.getByText('Detected on this server. Machine learning uses it.', { exact: true }).waitFor();
    assert.equal(await page.getByRole('link', { name: 'Port 2290', exact: true }).getAttribute('href'), 'http://127.0.0.1:2290');
    assert(await page.getByText('Family <b>archive</b>', { exact: true }).isVisible(), 'Other library names are escaped');
    for (const name of ['Library setup', 'Services', 'Storage', 'Database backups', 'Updates', 'Activity', 'Settings']) {
      await page.getByRole('navigation').getByRole('button', { name, exact: true }).click();
      await page.getByRole('heading', { name, exact: true }).waitFor();
    }
    assert.equal(await page.evaluate(() => window.leak), undefined);
    await page.getByRole('button', { name: 'Services', exact: true }).click();
    await page.getByRole('button', { name: 'Check connections', exact: true }).click();
    await page.getByText('Connected', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: 'Updates', exact: true }).click();
    await page.getByRole('button', { name: 'Disable automatic updates', exact: true }).click();
    await page.getByText('Automatic updates are disabled.', { exact: true }).waitFor();
    assert.equal(calls.find(c => c.endpoint === 'auto-update').input.enabled, false);
    await page.getByRole('button', { name: 'Review rollback', exact: true }).click();
    await page.locator('#review-confirm').check();
    await page.getByRole('button', { name: 'Confirm and continue', exact: true }).click();
    await page.getByRole('heading', { name: 'Activity', exact: true }).waitFor();
    assert.equal(calls.filter(c => c.endpoint === 'rollback').length, 1);
    await page.getByRole('button', { name: 'Services', exact: true }).click();
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    assert(!calls.some(c => c.endpoint === 'control'));
    await page.getByRole('button', { name: 'Confirm', exact: true }).click();
    await page.getByText('Stopped', { exact: true }).waitFor();
    assert.equal(calls.find(c => c.endpoint === 'control').input.action, 'stop');
    await page.getByRole('button', { name: 'View log', exact: true }).click();
    await page.locator('.log').waitFor();
    assert.match(await page.locator('.log').textContent(), /sanitized log/);
    assert.equal(await page.evaluate(() => window.leak), undefined);
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: 'Container settings', exact: true }).click();
    assert.match(await page.getByLabel('Settings (JSON)').inputValue(), /America\/Edmonton/);
    await page.getByLabel('Settings (JSON)').fill('');
    await page.getByRole('button', { name: 'Apply settings', exact: true }).click();
    await page.getByText('Enter a JSON object', { exact: true }).waitFor();
    await page.getByLabel('Settings (JSON)').fill('[1]');
    await page.getByRole('button', { name: 'Apply settings', exact: true }).click();
    await page.getByText('Enter a JSON object', { exact: true }).waitFor();
    assert(!calls.some(c => c.endpoint === 'container-settings' && c.input));
    await page.getByLabel('Settings (JSON)').fill('{"database":{"memory":"2g"}}');
    await page.getByRole('button', { name: 'Apply settings', exact: true }).click();
    await page.getByRole('heading', { name: 'Activity', exact: true }).waitFor();
    const saved = calls.find(c => c.endpoint === 'container-settings' && c.input).input;
    assert.deepEqual(saved.services, { database: { memory: '2g' } }); assert.match(saved.key, /^[a-f0-9-]{36}$/);
    await page.getByRole('button', { name: 'Database backups', exact: true }).click();
    await page.getByRole('button', { name: 'Unlock with recovery key', exact: true }).click();
    await page.getByLabel('Recovery key', { exact: true }).fill('fixture recovery key');
    await page.getByRole('button', { name: 'Unlock', exact: true }).click();
    await page.getByRole('button', { name: 'Review restore', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Review restore', exact: true }).click();
    const apply = page.getByRole('button', { name: 'Confirm and continue', exact: true });
    assert.equal(await apply.isDisabled(), true);
    assert.match(await page.locator('.review-json').textContent(), /3434/);
    await page.locator('#review-confirm').check();
    await apply.click();
    await page.getByRole('heading', { name: 'Activity', exact: true }).waitFor();
    assert.equal(calls.filter(c => c.endpoint === 'restore').length, 1);
    assert.match(calls.find(c => c.endpoint === 'restore').input.key, /^[a-f0-9-]{36}$/);
    installation = null;
    await page.getByRole('navigation').getByRole('button', { name: 'Overview', exact: true }).click();
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    // Existing unmanaged Docker Frameleaf server is surfaced right on Overview and can be added to Manager.
    await page.getByText('Existing Frameleaf server detected', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Add to Manager', exact: true }).click();
    assert.equal(await page.getByLabel('Library web port', { exact: true }).inputValue(), '2283');
    blockReview = true;
    await page.getByRole('button', { name: 'Review takeover', exact: true }).click();
    await page.getByText('Pre-flight checks blocked continuation', { exact: true }).waitFor();
    assert.equal(await page.locator('#review-confirm').count(), 0, 'Blocked review must not allow confirmation');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    blockReview = false;
    await page.getByRole('button', { name: 'Add to Manager', exact: true }).click();
    await page.getByRole('button', { name: 'Review takeover', exact: true }).click();
    await page.locator('#review-confirm').check();
    await page.getByRole('button', { name: 'Confirm and continue', exact: true }).click();
    await page.getByRole('heading', { name: 'Activity', exact: true }).waitFor();
    assert.equal(calls.filter(c => c.endpoint === 'review' && c.input.kind === 'adopt').length, 2);
    assert.equal(calls.filter(c => c.endpoint === 'install').length, 1);
    await page.getByRole('navigation').getByRole('button', { name: 'Library setup', exact: true }).click();
    await page.getByRole('button', { name: 'Import settings', exact: true }).click();
    await page.getByRole('button', { name: 'Edit settings', exact: true }).click();
    await page.getByText(/these settings as they are: oauth/).waitFor();
    await page.getByLabel('Server settings (JSON)').fill('{"ffmpeg":{"crf":30}}');
    await page.getByRole('button', { name: 'Save for this import', exact: true }).click();
    await page.getByText('Settings saved for this import.', { exact: true }).waitFor();
    assert.deepEqual(sourceSettings, { ffmpeg: { crf: 30 } });
    await page.getByRole('button', { name: 'Use Immich settings', exact: true }).click();
    await page.getByText('Using the settings from your Immich installation.', { exact: true }).waitFor();
    assert.equal(calls.filter(c => c.endpoint === 'source-settings').at(-1).input.settings, null);
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: 'Create a new library', exact: true }).click();
    assert.equal(await page.getByLabel('Library web port', { exact: true }).inputValue(), '2291');
    assert.equal(await page.getByLabel('Machine learning', { exact: true }).inputValue(), 'true', 'A detected GPU turns machine learning on by default');
    await page.getByLabel('Library web port', { exact: true }).fill('4567');
    await page.getByRole('button', { name: 'Review installation', exact: true }).click();
    const details = await page.locator('.review-json').textContent();
    assert(details.includes('/volume1/photos') && details.includes('4567') && details.includes('"ml": true'));
    assert.equal(calls.filter(call => call.endpoint === 'install').length, 1);
    await page.locator('#review-confirm').check();
    await page.getByRole('button', { name: 'Confirm and continue', exact: true }).click();
    await page.getByRole('heading', { name: 'Activity', exact: true }).waitFor();
    assert.equal(calls.filter(call => call.endpoint === 'install').length, 2);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.setViewportSize({ width: 760, height: 740 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    signedIn = false;
    await page.getByRole('navigation').getByRole('button', { name: 'Storage', exact: true }).click();
    await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
    assert.equal(await page.locator('#connection').textContent(), 'Sign in required');
    await page.getByLabel('Password', { exact: true }).fill('fixture administrator password');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('navigation').getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
    assert.equal(await page.locator('#connection').textContent(), 'Sign in required');
    claimed = false;
    await page.reload();
    await page.getByRole('button', { name: 'Create administrator', exact: true }).waitFor();
    assert.equal(await page.locator('#connection').textContent(), 'Administrator setup required');
    assert.equal(await page.locator('#auth-form input').count(), 2, 'DSM setup asks only for Manager name and password');
    assert.equal(await page.locator('[name=proof]').count(), 0);
    await page.getByLabel('Administrator name', { exact: true }).fill('Fixture owner');
    await page.getByLabel('Password', { exact: true }).fill('fixture administrator password');
    await page.getByRole('button', { name: 'Create administrator', exact: true }).click();
    await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
    assert.deepEqual(calls.find(c => c.endpoint === 'dsm-setup').input, { name: 'Fixture owner', password: 'fixture administrator password' });
    assert.equal(calls.find(c => c.endpoint === 'dsm-setup').dsmToken, 'fixture-dsm-csrf');
    assert(calls.filter(c => c.endpoint !== 'dsm-setup').every(c => c.dsmToken === undefined), 'DSM tokens must never reach Manager');
    assert(!calls.some(c => c.endpoint === 'claim'), 'The browser must claim only through the DSM administrator helper');
    unavailable = true;
    await page.reload();
    await page.getByText('Manager unavailable: fixture offline', { exact: true }).waitFor();
    assert.equal(await page.locator('#connection').textContent(), 'Manager unavailable');
    assert.deepEqual(errors, []);
    console.log('PASS: native UI authentication, all views, escaped API values, actual service commands, log, backup unlock, restore review gate, operation identity, container and import settings, processing, other libraries, responsive layout and sign out.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => server.close());
