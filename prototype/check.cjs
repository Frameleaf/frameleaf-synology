// Run npm ci, npx playwright install chromium, then npm test.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const artifacts = path.join(__dirname, '.artifacts');
fs.mkdirSync(artifacts, { recursive: true });
const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/assets/frameleaf-app-icon.svg', ['assets/frameleaf-app-icon.svg', 'image/svg+xml']],
  ['/assets/frameleaf-logo-light.svg', ['assets/frameleaf-logo-light.svg', 'image/svg+xml']],
]);
const server = http.createServer((request, response) => {
  const file = files.get(request.url);
  if (!file) { response.writeHead(404); response.end(); return; }
  response.writeHead(200, { 'Content-Type': file[1] });
  response.end(fs.readFileSync(path.join(__dirname, file[0])));
});
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
    const errors = [], requests = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => requests.push(request.url()));
    await page.goto(base);
    await page.screenshot({ path: path.join(artifacts, 'overview.png') });
    for (const name of ['Services', 'Storage', 'Database backups', 'Updates', 'Activity', 'Settings']) {
      await page.getByRole('button', { name, exact: true }).click();
      assert.equal(await page.locator('main h1').textContent(), name);
      assert.doesNotMatch(await page.locator('body').innerText(), /prototype|demonstration|sample|simulat|preview/i);
      if (['Services', 'Storage'].includes(name)) await page.screenshot({ path: path.join(artifacts, name.toLowerCase() + '.png') });
    }
    for (const action of ['help', 'open-library', 'key', 'export', 'administrator', 'update-review']) {
      if (action === 'open-library') await page.getByRole('button', { name: 'Overview', exact: true }).click();
      if (['key', 'export', 'administrator'].includes(action)) await page.getByRole('button', { name: 'Settings', exact: true }).click();
      if (action === 'update-review') await page.getByRole('button', { name: 'Updates', exact: true }).click();
      await page.locator(`[data-action="${action}"]`).first().click();
      assert.doesNotMatch(await page.locator('#dialog').innerText(), /prototype|demonstration|sample|simulat|preview/i);
      await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
    }
    await page.getByRole('button', { name: 'Services', exact: true }).click();
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    await page.getByRole('button', { name: 'Stop services', exact: true }).click();
    assert.equal(await page.getByText('Stopped', { exact: true }).count(), 2);
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await page.getByRole('button', { name: 'View log', exact: true }).click();
    assert.match(await page.locator('.log').textContent(), /health check passed/);
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: 'Minimize', exact: true }).click();
    assert.equal(await page.locator('#window').isVisible(), false);
    await page.getByRole('button', { name: 'Launch Frameleaf Manager', exact: true }).click();
    assert.equal(await page.locator('#window').isVisible(), true);
    await page.getByRole('button', { name: 'Maximize', exact: true }).click();
    assert.match(await page.locator('#window').getAttribute('class'), /maximized/);
    await page.getByRole('button', { name: 'Maximize', exact: true }).click();
    await page.locator('#scenario').selectOption('first');
    assert.equal(await page.evaluate(() => document.querySelector('.desktop').scrollLeft), 0);
    assert((await page.locator('#window').boundingBox()).x >= 0, 'Maximize/restore must not shift the desktop');
    assert.doesNotMatch(await page.locator('body').innerText(), /prototype|demonstration|sample|simulat|preview/i);
    await page.screenshot({ path: path.join(artifacts, 'setup.png') });
    await page.getByRole('button', { name: /Create a new library/ }).click();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await page.locator('#database').fill('/volume1/../restricted');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    assert.match(await page.locator('#toast').textContent(), /without spaces or traversal/);
    assert.equal(await page.locator('#database').isVisible(), true);
    await page.getByRole('button', { name: 'Browse', exact: true }).first().click();
    await page.getByRole('button', { name: '/volume1/docker/frameleaf/databases', exact: true }).click();
    await page.locator('#enable-ml').selectOption('on');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: 'Start installation', exact: true }).isDisabled(), true);
    await page.locator('#review-confirm').check();
    assert.doesNotMatch(await page.locator('body').innerText(), /prototype|demonstration|sample|simulat|preview/i);
    await page.screenshot({ path: path.join(artifacts, 'review.png') });
    await page.getByRole('button', { name: 'Start installation', exact: true }).click();
    await page.getByRole('button', { name: 'Pause installation', exact: true }).click();
    assert.doesNotMatch(await page.locator('body').innerText(), /prototype|demonstration|sample|simulat|preview/i);
    await page.getByRole('button', { name: 'Resume installation', exact: true }).click();
    await page.getByRole('button', { name: 'View overview', exact: true }).waitFor({ timeout: 12000 });
    await page.getByRole('button', { name: 'View overview', exact: true }).click();
    assert.equal(await page.getByText('Running', { exact: true }).count(), 3);
    await page.locator('#scenario').selectOption('first');
    await page.getByRole('button', { name: /Import an Immich library/ }).click();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await page.locator('#review-confirm').check();
    await page.getByRole('button', { name: 'Start installation', exact: true }).click();
    await page.getByRole('button', { name: 'View overview', exact: true }).waitFor({ timeout: 12000 });
    await page.getByRole('button', { name: 'View overview', exact: true }).click();
    await page.getByRole('button', { name: 'Storage', exact: true }).click();
    assert.equal(await page.getByText('/volume1/photos/immich', { exact: true }).count(), 1);
    await page.locator('#scenario').selectOption('first');
    await page.getByRole('button', { name: /Restore a database backup/ }).click();
    assert.equal(await page.locator('#recovery-key').getAttribute('type'), 'password');
    await page.locator('#scenario').selectOption('interrupted');
    assert.equal(await page.getByRole('button', { name: 'Resume installation', exact: true }).count(), 1);
    await page.setViewportSize({ width: 900, height: 740 });
    await page.locator('#scenario').selectOption('installed');
    await page.screenshot({ path: path.join(artifacts, 'compact.png') });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.setViewportSize({ width: 760, height: 740 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    assert.deepEqual(errors, []);
    assert(requests.every(url => url.startsWith(`${base}/`)), 'Prototype must make only local asset requests');
    console.log('PASS: navigation, services/logs, window controls, setup, folder validation, ML, review gate, interruption/resume, import mappings, restore, compact layouts, no console errors, local requests only.');
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
