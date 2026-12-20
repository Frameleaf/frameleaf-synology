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
let ops = [];
let installation = { name: 'Home library', ml: true, release: 'frameleaf-v3.1.0-1', databasePath: '/volume1/docker/databases/new', databaseRoot: '/volume1/docker/databases', mounts: [{ source: '/volume1/photos', target: '/data', readOnly: false }] };
let retainedDbs = [{ path: '/volume1/docker/databases/old-pg', present: true }];
let retainedMedia = [{ source: '/volume1/old-photos', destination: '/volume1/photos' }];
let dbBackups = [{ id: 'b'.repeat(64), time: '2026-10-07T12:00:00Z' }, { id: 'e'.repeat(64), time: '2026-10-06T12:00:00Z' }];
const protectedBackups = ['b'.repeat(64)];
let sb = {
  state: 'off',
  cloud: { state: 'unlinked', account: null, code: null, locationId: null, takeover: null, unrecorded: false, keyCopyAt: null },
  settings: { folders: [], exclusions: ['*.tmp', 'cache/'], schedule: { time: '02:00', stop: null }, limitMbps: null, retention: { keepLast: 7, keepDays: 30, keepMonthly: 12 } },
  key: { saved: false, savedAt: null },
  folders: [{ kind: 'manager', role: 'recovery', path: '/volume1/backups/frameleaf-database', files: 4, bytes: 1024 * 500 }],
  running: null,
  last: null,
  check: null,
  next: null,
  runs: [],
  snapshots: [{ key: 's/202612100200-0123456789abcdef', time: '2026-12-10T02:00:00Z' }],
};
let sbPurge = null;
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
    const names = new Map([['/', 'index.html'], ['/manager-helpers.js', 'manager-helpers.js'], ['/app.js', 'app.js'], ['/style.css', 'style.css'], ['/assets/frameleaf-logo-light.svg', 'assets/frameleaf-logo-light.svg']]);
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
  if (endpoint === 'dashboard') { reply({ csrf: 'fixture-csrf', installation, autoUpdate, rollback: installation ? { from: 'frameleaf-v3.1.0-1', to: 'frameleaf-v3.0.0-1', updatedAt: Date.now() - 3600_000, until: Date.now() + 86400_000, check: { state: 'attention', findings: [{ kind: 'missing_assets', count: 12 }] } } : null, otherWriters: installation ? ['syncthing-writer'] : [], retainedMedia: installation ? retainedMedia : [], administrator: { name: 'Owner <script>window.leak=true</script>' }, managerOrigin: base, backupRoot: '/volume1/backups', host: { name: 'diskstation', available: true, acceleration: 'openvino', processors: 4, memory: 8 * 1024 ** 3 }, installations: [{ name: 'Home library', current: true, running: true, appPort: 2283, managerUrl: null }, { name: 'Family <b>archive</b>', current: false, running: false, appPort: 2290, managerUrl: null }], suggestedPort: 2291, appUrl: base.replace(/:\d+$/, ':2283'), services: [{ id: 'a'.repeat(64), service: 'server', running, health: 'unknown' }], operations: ops, storageRoots: ['/volume1/photos'], databaseStorage: { suggestedPath: '/volume1/docker/databases' }, summary: { assets: 42, users: 1, albums: 2 } }); return; }
  if (endpoint === 'drives') { reply({ drives: [{ path: '/volume2', name: 'nvme0', label: 'NVMe SSD', kind: 'nvme', speed: 'fast', freeBytes: 500 * 1024 ** 3, base: '/volume2' }], database: { status: 'found', drive: { path: '/volume2', label: 'NVMe SSD' } }, thumbs: { status: 'found', drive: { path: '/volume2', label: 'NVMe SSD' } } }); return; }
  if (endpoint === 'source-review') { reply({ source: { id: input.sourceId }, backup: { action: 'create' } }); return; }
  if (endpoint === 'recover') { ops = ops.map(o => o.id === input.id ? { ...o, state: 'complete', error: 'media_move_cancelled_original_retained' } : o); reply({ sourceStopped: true }); return; }
  if (endpoint === 'storage') { reply([{ path: '/volume1/photos', uses: ['media'], totalBytes: 1024 ** 4, availableBytes: 1024 ** 3, lowOnSpace: false, measurable: true }]); return; }
  if (endpoint === 'storage-usage') { reply({ media: { path: '/volume1/photos', bytes: 2 * 1024 ** 3 }, database: { path: '/volume1/docker/databases', bytes: 256 * 1024 ** 2 }, thumbnails: { path: '/volume1/photos/thumbs', own: false, missing: false, bytes: 128 * 1024 ** 2, files: 400 }, drives: [], suggestions: { database: null, thumbs: { status: 'found', drive: { path: '/volume2' } } } }); return; }
  if (endpoint === 'retained-databases') { reply(retainedDbs); return; }
  if (endpoint === 'remove-retained-database') { retainedDbs = retainedDbs.filter(r => r.path !== input.path); reply({ removed: true }); return; }
  if (endpoint === 'folders') {
    const p = input.path === '/' ? '/' : input.path;
    if (p === '/volume1') reply({ path: '/volume1', parent: '/', folders: [{ name: 'documents', path: '/volume1/documents' }, { name: 'photo', path: '/volume1/photo' }, { name: 'photos', path: '/volume1/photos' }], truncated: false });
    else reply({ path: p, parent: '/volume1', folders: [{ name: 'archive', path: `${p}/archive` }], truncated: false });
    return;
  }
  if (endpoint === 'create-folder') { const created = `${input.path}/${input.name}`; reply({ path: created, parent: input.path, folders: [], truncated: false }); return; }
  if (endpoint === 'review-move') { reply({ id: 'move-lib-review', mounts: [{ source: input.root }] }); return; }
  if (endpoint === 'move-library') { reply({ id: 'move-lib-op' }); return; }
  if (endpoint === 'review-thumbnail-move') { reply({ id: 'move-thumbs-review', root: input.root, exact: !!input.exact, fresh: !!input.fresh, files: input.fresh ? 3 : 400, bytes: input.fresh ? 512 * 1024 : 128 * 1024 ** 2, ...(input.fresh ? { assets: 42 } : {}), networkShare: false }); return; }
  if (endpoint === 'move-thumbnails') { reply({ id: 'move-thumbs-op' }); return; }
  if (endpoint === 'review-database-move') { reply({ id: 'move-db-review', databaseStorage: { root: input.databaseRoot } }); return; }
  if (endpoint === 'move-database') { reply({ id: 'move-db-op' }); return; }
  if (endpoint === 'releases') { reply([{ tag: 'frameleaf-v3.1.0-1', publishedAt: '2026-12-18T00:00:00Z', notes: 'Faster thumbnails and backup checks.' }, { tag: 'frameleaf-v3.1.0-2', publishedAt: '2026-12-20T00:00:00Z' }]); return; }
  if (endpoint === 'control') { running = input.action !== 'stop'; reply({ id: 'fixture-operation' }); return; }
  if (endpoint === 'logs') { reply({ logs: 'sanitized log <script>window.leak=true</script>' }); return; }
  if (endpoint === 'diagnostics') { reply({ checks: [{ name: 'Docker', ok: true, detail: 'Connected' }] }); return; }
  if (endpoint === 'auto-update') { autoUpdate = input.enabled; reply({ enabled: autoUpdate }); return; }
  if (endpoint === 'review-rollback') { reply({ id: 'rollback-review', from: 'frameleaf-v3.1.0-1', to: 'frameleaf-v3.0.0-1', updatedAt: Date.now() - 3600_000, since: { uploads: 3, libraryFiles: 0, albums: 1, names: 0 } }); return; }
  if (endpoint === 'rollback') { reply({ id: 'fixture-operation' }); return; }
  if (endpoint === 'backup-status') { reply({ unlocked, protected: protectedBackups }); return; }
  if (endpoint === 'unlock-backups') { unlocked = true; reply({ unlocked }); return; }
  if (endpoint === 'backups') { reply(dbBackups); return; }
  if (endpoint === 'backup-delete') { dbBackups = dbBackups.filter(b => b.id !== input.id); reply({ unlocked, protected: protectedBackups }); return; }
  if (endpoint === 'review-restore') { reply({ id: 'restore-review', port: 3434, release: 'frameleaf-v3.1.0-1', mediaIncluded: false, replacesInstallation: true, databaseStorage: { root: input.databaseRoot } }); return; }
  if (endpoint === 'review') { reply(blockReview ? { ready: false, checks: [{ id: 'port', status: 'problem', code: 'port_in_use', detail: 'Port 2283 is busy' }] } : { ready: true, id: 'install-review', tag: input.tag, port: input.port, ml: input.ml, databaseStorage: { root: input.databaseRoot }, recovery: 'Database only' }); return; }
  if (endpoint === 'install') { reply({ id: 'fixture-operation' }); return; }
  if (endpoint === 'review-update') { reply({ id: 'update-review', from: 'frameleaf-v3.1.0-1', to: input.tag, recovery: 'Database only' }); return; }
  if (endpoint === 'restore' || endpoint === 'update') { reply({ id: 'fixture-operation' }); return; }
  if (endpoint === 'container-settings') { if (input) { containerServices = input.services; reply({ id: 'fixture-operation' }); } else reply({ services: containerServices, stack: 'services:\n  frameleaf-server: {}\n', outside: {} }); return; }
  if (endpoint === 'sources') { reply({ sources: [{ id: 'c'.repeat(64), project: 'immich', product: 'Immich', version: 'v2.1.0', unsupportedSettings: ['oauth'] }], existingServers: [{ id: 'd'.repeat(64), project: 'frameleaf', product: 'Frameleaf', version: 'v3.1.0-1', port: 2283, ml: true, summary: { assets: 150, users: 2, albums: 4 }, mounts: [{ source: '/volume1/photos', target: '/data', readOnly: false }] }], refused: [] }); return; }
  if (endpoint === 'source-settings') { if (input.settings !== undefined) sourceSettings = input.settings ?? { ffmpeg: { crf: 23 } }; reply({ settings: sourceSettings, source: { unsupportedSettings: input.settings === undefined ? ['oauth'] : [] } }); return; }
  if (endpoint === 'photo-app-sources') { reply({ sources: [{ container: 'f'.repeat(64), kind: 'photoprism', name: 'PhotoPrism', version: '240915', database: 'sqlite', importable: true }] }); return; }
  if (endpoint === 'photo-app-capture') {
    const id = '11111111-1111-4111-8111-111111111111';
    ops = [{ id, kind: 'import', state: 'awaiting-review', createdAt: Date.now(), step: 'awaiting-review' }];
    reply({ id }); return;
  }
  if (endpoint === 'photo-app-folder') { reply({ id: '22222222-2222-4222-8222-222222222222' }); return; }
  if (endpoint === 'photo-app-inspect') { reply({ format: 'frameleaf-library-import-inspection', source: { kind: 'photoprism', version: '240915', identity: 'pp-1', revision: 'rev', schemaSha256: 'a'.repeat(64) }, tested: true, testedVersion: '240915', summary: { owners: 1, assets: 20, albums: 2, files: 20, bytes: '100000' }, owners: [{ sourceId: 'admin', name: 'Admin', email: 'admin@example.com', assets: 20, restrictions: [] }], losses: [{ code: 'stacks_flattened', count: 1 }] }); return; }
  if (endpoint === 'photo-app-prepare') { reply({ ready: true, id: input.operationId, approvalToken: '33333333-3333-4333-8333-333333333333', tag: input.review.tag, port: input.review.port, ml: input.review.ml, commonImport: { source: 'photoprism', version: '240915', requiresBootstrap: true, requiredMediaBytes: 100000, summary: { owners: 1, assets: 20, files: 20, albums: 2, preservationDifferences: 1 } } }); return; }
  if (endpoint === 'photo-app-cancel') { ops = []; reply({ cancelled: true }); return; }
  // Server Backup endpoints
  if (endpoint === 'server-backup') { reply(sb); return; }
  if (endpoint === 'server-backup-restored-settings') { reply({ restored: null }); return; }
  if (endpoint === 'server-backup-cloud-link') { sb.cloud = { ...sb.cloud, state: 'linking', code: { userCode: 'ABCD-1234', approveAt: 'https://frameleaf.cloud/link?code=ABCD-1234', intervalSec: 5 } }; reply(sb); return; }
  if (endpoint === 'server-backup-cloud-check') { sb.cloud = { ...sb.cloud, state: 'linked', code: null, account: { label: 'Home Cloud', email: 'owner@example.com', dataRegion: 'na' } }; reply({ ...sb, linking: 'linked' }); return; }
  if (endpoint === 'server-backup-cloud-usage') { reply({ bytesCurrent: 5 * 1024 ** 3, accountBytesCurrent: 12 * 1024 ** 3, allowanceBytes: 100 * 1024 ** 3, readOnly: false, readOnlyReason: null }); return; }
  if (endpoint === 'server-backup-cloud-purge') { reply({ purge: sbPurge }); return; }
  if (endpoint === 'server-backup-cloud-locations') { reply({ locations: [{ locationId: 'us-east', city: 'Ashburn', country: 'United States', countryCode: 'US' }] }); return; }
  if (endpoint === 'server-backup-cloud-location') { sb.cloud.locationId = input.locationId; reply(sb); return; }
  if (endpoint === 'server-backup-settings') {
    if (input.folders.includes('/volume1/overlap-fail')) { reply({ code: 'server_backup_folders_overlap', detail: '/volume1/overlap-fail' }, 409); return; }
    sb.settings = input; reply(sb); return;
  }
  if (endpoint === 'server-backup-turn-on') { sb.state = 'on'; sb.settings = input; sb.next = Date.now() + 3600_000; reply(sb); return; }
  if (endpoint === 'server-backup-turn-off') { sb.state = 'off'; sb.next = null; reply(sb); return; }
  if (endpoint === 'server-backup-first-key') { reply({ code: 'FLRK-AAAA-BBBB-CCCC-DDDD' }); return; }
  if (endpoint === 'server-backup-key-saved') { sb.key = { saved: true, savedAt: Date.now() }; reply(sb); return; }
  if (endpoint === 'server-backup-key') { reply({ code: 'FLRK-AAAA-BBBB-CCCC-DDDD' }); return; }
  if (endpoint === 'server-backup-key-copy') { sb.cloud.keyCopyAt = input.passphrase === null ? null : Date.now(); reply(sb); return; }
  if (endpoint === 'server-backup-run') { sb.running = { kind: 'backup', trigger: 'you', startedAt: Date.now(), files: 12, bytes: 50 * 1024 ** 2, totalBytes: 100 * 1024 ** 2, bytesPerSecond: 10 * 1024 ** 2, secondsLeft: 5 }; reply(sb); return; }
  if (endpoint === 'server-backup-check') {
    sb.running = { kind: 'verify', trigger: 'you', startedAt: Date.now(), files: 0, bytes: 40, totalBytes: 100, bytesPerSecond: 0, secondsLeft: null };
    sb.check = { state: 'done', at: Date.now(), outcome: { kind: 'verify', snapshots: 1, missing: 2, damaged: 0, unsafe: 0, lost: 0, newest: false }, error: null, complete: null, found: false };
    sb.runs = [{ id: 1, kind: 'verify', trigger: 'you', state: 'done', startedAt: Date.now() - 5000, finishedAt: Date.now(), outcome: sb.check.outcome, error: null }];
    reply(sb); return;
  }
  if (endpoint === 'server-backup-stop') { sb.running = null; reply(sb); return; }
  if (endpoint === 'server-backup-browse') { reply({ path: input.path, entries: [{ name: 'volume1', type: 'folder', bytes: 0, modified: 0 }, { name: 'notes.txt', type: 'file', bytes: 2048, modified: Date.now() }] }); return; }
  if (endpoint === 'server-backup-contents') { reply({ folders: [{ path: '/volume1/documents', kind: 'folder', files: 10, bytes: 40960, reachable: true }, { path: '/volume9/old-nas', kind: 'folder', files: 5, bytes: 10240, reachable: false }] }); return; }
  if (endpoint === 'server-backup-restore') { reply(sb); return; }
  if (endpoint === 'server-backup-cloud-machines') { reply({ machines: [{ instanceId: '44444444-4444-4444-8444-444444444444', name: 'Old DS920+', lastBackupAt: '2026-12-01T02:00:00Z' }] }); return; }
  if (endpoint === 'server-backup-cloud-takeover') { sb.cloud.takeover = { fromInstanceId: input.instanceId }; reply(sb); return; }
  if (endpoint === 'server-backup-cloud-takeover-check') { sb.cloud.takeover = null; reply({ ...sb, takeover: 'approved' }); return; }
  if (endpoint === 'server-backup-adopt-key') { sb.key = { saved: true, savedAt: Date.now() }; reply(sb); return; }
  if (endpoint === 'server-backup-delete') { sb.state = 'off'; sbPurge = { status: 'held', requestedBy: 'owner', holdUntil: '2027-01-09T00:00:00Z', purgeBy: '2027-03-10T00:00:00Z', cancellable: true }; reply({ ...sb, purge: sbPurge }); return; }
  if (endpoint === 'server-backup-keep') { sbPurge = null; reply({ ...sb, purge: null }); return; }
  if (endpoint === 'server-backup-cloud-disconnect') { sb.state = 'off'; sb.cloud = { state: 'unlinked', account: null, code: null, locationId: null, takeover: null, unrecorded: false, keyCopyAt: null }; reply(sb); return; }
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
    await page.getByText(/Detected on this server\. Machine learning uses it\./).waitFor();
    await page.getByText('syncthing-writer', { exact: true }).waitFor();
    await page.getByText(/12 photos aren’t showing/).waitFor();
    assert.equal(await page.getByRole('link', { name: 'Port 2290', exact: true }).getAttribute('href'), 'http://127.0.0.1:2290');
    assert(await page.getByText('Family <b>archive</b>', { exact: true }).isVisible(), 'Other library names are escaped');
    for (const name of ['Library setup', 'Services', 'Storage', 'Server backup', 'Database backups', 'Updates', 'Activity', 'Settings']) {
      await page.getByRole('navigation').getByRole('button', { name, exact: true }).click();
      await page.getByRole('heading', { name, exact: true }).waitFor();
    }
    assert.equal(await page.evaluate(() => window.leak), undefined);

    // Deep-link hash navigation (#page=<slug>) on fresh load, hashchange, invalid slug fallback, and Synology backup guidance
    await page.goto('about:blank');
    await page.goto(base + '/frameleaf-manager/#page=storage');
    await page.getByRole('heading', { name: 'Storage', exact: true }).waitFor();
    await page.getByText('Synology Hyper Backup & Btrfs snapshots', { exact: true }).waitFor();
    await page.getByText(/Point Hyper Backup or Btrfs snapshots at your original photos folder and encrypted database backups folder—never at the live PostgreSQL database directory while Frameleaf is running\./).waitFor();
    await page.goto('about:blank');
    await page.goto(base + '/frameleaf-manager/#page=backups');
    await page.getByRole('heading', { name: 'Database backups', exact: true }).waitFor();
    await page.getByText('Hyper Backup & Synology snapshots', { exact: true }).waitFor();
    await page.getByText(/These encrypted database snapshots are safe to copy off-NAS with Synology Hyper Backup or Btrfs snapshots\. Avoid backing up live PostgreSQL data files directly\./).waitFor();
    await page.evaluate(() => { location.hash = '#page=services'; });
    await page.getByRole('heading', { name: 'Services', exact: true }).waitFor();
    await page.goto('about:blank');
    await page.goto(base + '/frameleaf-manager/#page=unknown');
    await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
    await page.goto('about:blank');
    await page.goto(base + '/frameleaf-manager/');
    await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();

    // Server Backup full lifecycle: Cloud link, storage location, folder browser, key, escrow, run/stop, restore, takeover, purge/keep, disconnect
    await page.getByRole('navigation').getByRole('button', { name: 'Server backup', exact: true }).click();
    await page.getByRole('button', { name: 'Connect Frameleaf Cloud', exact: true }).click();
    await page.getByText('ABCD-1234', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Check approval', exact: true }).click();
    await page.getByText(/Home Cloud/).waitFor();
    await page.getByRole('button', { name: 'Save storage region', exact: true }).click();
    await page.getByText('Cloud backup storage region saved.', { exact: true }).waitFor();
    assert.equal(calls.find(c => c.endpoint === 'server-backup-cloud-location').input.locationId, 'us-east');
    await page.getByRole('button', { name: 'Add folder', exact: true }).click();
    await page.getByLabel('Or enter a host folder path directly', { exact: true }).fill('/volume1/overlap-fail');
    await page.getByRole('button', { name: 'Use entered path', exact: true }).click();
    await page.getByText(/server backup folders overlap/).waitFor();
    await page.getByRole('button', { name: 'Use this folder', exact: true }).click();
    await page.getByText('Added /volume1/photos to Server Backup.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Turn on Server Backup', exact: true }).click();
    await page.getByText('Server Backup turned on.', { exact: true }).waitFor();
    assert.equal(calls.filter(c => c.endpoint === 'server-backup-turn-on').length, 1);
    await page.getByRole('button', { name: 'Show & save recovery key', exact: true }).click();
    await page.getByText('FLRK-AAAA-BBBB-CCCC-DDDD', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'I have saved my recovery key', exact: true }).click();
    await page.getByText('Recovery key confirmed saved.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Keep locked key copy in Cloud', exact: true }).click();
    await page.getByLabel('Manager password', { exact: true }).fill('fixture administrator password');
    await page.getByLabel('Escrow passphrase', { exact: true }).fill('very-strong-escrow-passphrase');
    await page.getByRole('button', { name: 'Save locked copy', exact: true }).click();
    await page.getByText('Locked recovery key copy saved in Frameleaf Cloud.', { exact: true }).waitFor();
    assert.equal(calls.find(c => c.endpoint === 'server-backup-key-copy').input.passphrase, 'very-strong-escrow-passphrase');
    await page.getByRole('button', { name: 'Back up now', exact: true }).click();
    await page.getByText('Server backup in progress', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    await page.getByText('Stop requested for Server Backup.', { exact: true }).waitFor();
    // FL-2028: on-demand backup integrity check, verify progress, and damaged check warning
    await page.getByRole('button', { name: 'Check now', exact: true }).click();
    await page.getByText('Checking your backups', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    await page.getByText('Some backups may not restore fully', { exact: true }).waitFor();
    await page.getByText(/2 stored pieces are missing/).first().waitFor();
    assert.equal(calls.filter(c => c.endpoint === 'server-backup-check').length, 1);
    await page.getByRole('navigation').getByRole('button', { name: 'Overview', exact: true }).click();
    await page.getByText('Needs a look', { exact: true }).waitFor();
    await page.getByRole('navigation').getByRole('button', { name: 'Server backup', exact: true }).click();
    await page.getByRole('button', { name: 'Browse files', exact: true }).click();
    await page.locator('input[name="item"]').nth(1).check();
    await page.getByRole('button', { name: 'Restore selected', exact: true }).click();
    await page.getByText('Restore started.', { exact: true }).waitFor();
    assert.deepEqual(calls.find(c => c.endpoint === 'server-backup-restore').input.items, [['notes.txt']]);
    await page.getByRole('button', { name: 'Restore folders', exact: true }).click();
    const unreachableBox = page.locator('input[name="folder"][data-unreachable="1"]');
    assert.equal(await unreachableBox.isDisabled(), true, 'Unreachable folders stay disabled for in-place restore');
    await page.locator('#sb-restore-custom').check();
    assert.equal(await unreachableBox.isDisabled(), false, 'Custom destination enables restoring unreachable folders from an old NAS');
    await unreachableBox.check();
    await page.getByRole('button', { name: 'Start restore', exact: true }).click();
    await page.getByText('Folder restore started.', { exact: true }).waitFor();
    assert.deepEqual(calls.filter(c => c.endpoint === 'server-backup-restore').at(-1).input.items, [['volume1', 'documents'], ['volume9', 'old-nas']]);
    await page.getByRole('button', { name: 'Replace a previous server', exact: true }).click();
    await page.getByRole('button', { name: 'Request takeover', exact: true }).click();
    await page.getByRole('button', { name: 'Check takeover status', exact: true }).click();
    await page.getByText('Takeover status: approved.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Delete cloud backups', exact: true }).click();
    await page.getByLabel('Manager password', { exact: true }).fill('fixture administrator password');
    await page.getByRole('button', { name: 'Schedule Cloud deletion', exact: true }).click();
    await page.getByRole('button', { name: 'Keep backups (cancel deletion)', exact: true }).click();
    await page.getByText('Cloud backup deletion cancelled.', { exact: true }).waitFor();
    assert.equal(calls.filter(c => c.endpoint === 'server-backup-keep').length, 1);

    // Storage management: usage, retainedMedia, move thumbnails (Copy + Start fresh), freshRetryable, retained databases removal
    await page.getByRole('navigation').getByRole('button', { name: 'Storage', exact: true }).click();
    await page.getByText('Faster drive available: /volume2', { exact: true }).waitFor();
    await page.getByText('/volume1/old-photos', { exact: true }).waitFor();
    await page.getByText('Synology Hyper Backup & Btrfs snapshots', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Move thumbnails', exact: true }).click();
    await page.getByRole('button', { name: 'Review thumbnail move', exact: true }).click();
    await page.getByText(/400 files · 128 MB to copy/).waitFor();
    // Switch to Start fresh inside the review modal
    await page.locator('input[name="thumb-move-mode"][value="fresh"]').check();
    await page.getByText(/3 files · 512 KB to copy · 42 thumbnails to make again/).waitFor();
    await page.locator('#review-confirm').check();
    await page.getByRole('button', { name: 'Start fresh', exact: true }).click();
    await page.getByRole('heading', { name: 'Activity', exact: true }).waitFor();
    assert.equal(calls.filter(c => c.endpoint === 'move-thumbnails').length, 1);
    assert.equal(calls.filter(c => c.endpoint === 'review-thumbnail-move').at(-1).input.fresh, true);
    // FL-2152: failed thumbnail copy offers "Start fresh instead…" which recovers and reopens fresh review
    ops = [{ id: '55555555-5555-4555-8555-555555555555', kind: 'move-thumbnails', state: 'failed', canCancel: true, createdAt: Date.now(), error: 'media_copy_failed', thumbnailMove: { root: '/volume2/thumbs', exact: true, fresh: false, from: '/volume1/photos/thumbs' } }];
    await page.getByRole('navigation').getByRole('button', { name: 'Overview', exact: true }).click();
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await page.getByRole('button', { name: 'Start fresh instead…', exact: true }).click();
    await page.getByText(/42 thumbnails to make again/).waitFor();
    assert.equal(calls.filter(c => c.endpoint === 'recover').at(-1).input.id, '55555555-5555-4555-8555-555555555555');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    ops = [];
    await page.getByRole('navigation').getByRole('button', { name: 'Storage', exact: true }).click();
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    await page.getByRole('button', { name: 'Remove folder', exact: true }).click();
    await page.getByText('Retained database folder removed.', { exact: true }).waitFor();
    assert.equal(calls.find(c => c.endpoint === 'remove-retained-database').input.path, '/volume1/docker/databases/old-pg');

    await page.getByRole('navigation').getByRole('button', { name: 'Services', exact: true }).click();
    await page.getByRole('button', { name: 'Check connections', exact: true }).click();
    await page.getByText('Connected', { exact: true }).waitFor();
    await page.getByRole('heading', { name: 'Synology environment', exact: true }).waitFor();
    await page.getByText(/Open DSM over HTTPS/).waitFor();
    await page.getByText(/Library port 2283/).waitFor();
    await page.getByText(/Missing: @eaDir\/, #recycle\/, #snapshot\//).waitFor();
    await page.getByRole('button', { name: 'Close', exact: true }).click();

    // Server backup: Add Synology defaults exclusions -> save -> re-verify diagnostics OK
    await page.getByRole('navigation').getByRole('button', { name: 'Server backup', exact: true }).click();
    await page.getByRole('button', { name: 'Edit settings', exact: true }).click();
    await page.getByRole('button', { name: 'Add Synology defaults', exact: true }).click();
    await page.getByText('Added Synology exclusions', { exact: true }).waitFor();
    const exclusionsVal = await page.locator('#dialog textarea[name="exclusions"]').inputValue();
    for (const pat of ['@eaDir/', '#recycle/', '#snapshot/', '@SynoResource', '@SynoEAStream']) {
      assert(exclusionsVal.split('\n').includes(pat), `Expected ${pat} in exclusions`);
    }
    await page.getByRole('button', { name: 'Add Synology defaults', exact: true }).click();
    await page.getByText('Synology exclusions already included', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Save settings', exact: true }).click();
    await page.getByText('Server Backup settings saved.', { exact: true }).waitFor();

    await page.getByRole('navigation').getByRole('button', { name: 'Services', exact: true }).click();
    await page.getByRole('button', { name: 'Check connections', exact: true }).click();
    await page.getByText('@eaDir/, #recycle/, #snapshot/ excluded', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Close', exact: true }).click();

    await page.getByRole('button', { name: 'External folders', exact: true }).click();
    await page.getByText('Synology Photos detected', { exact: true }).waitFor();
    await page.locator('[data-pick-synology-photo="/volume1/photo"]').click();
    assert.equal(await page.getByLabel('Host folder on NAS', { exact: true }).inputValue(), '/volume1/photo');
    await page.getByLabel('Host folder on NAS', { exact: true }).fill('/volume1/documents');
    await page.getByLabel('Mount path inside server', { exact: true }).fill('/external/documents');
    await page.getByRole('button', { name: 'Add & apply', exact: true }).click();
    await page.getByRole('heading', { name: 'Activity', exact: true }).waitFor();
    assert.equal(containerServices['frameleaf-server'].mounts.length, 1);

    await page.getByRole('navigation').getByRole('button', { name: 'Updates', exact: true }).click();
    await page.getByText('Something looks different since the update', { exact: true }).waitFor();
    await page.locator('.release-notes', { hasText: 'Faster thumbnails and backup checks.' }).waitFor();
    await page.getByRole('button', { name: 'Disable automatic updates', exact: true }).click();
    await page.getByText('Automatic updates are disabled.', { exact: true }).waitFor();
    assert.equal(calls.find(c => c.endpoint === 'auto-update').input.enabled, false);
    await page.getByRole('button', { name: 'Review rollback', exact: true }).click();
    await page.getByText(/3 photos and videos uploaded since the update/).waitFor();
    const rollbackConfirmBtn = page.getByRole('button', { name: 'Go back to 3.0.0-1', exact: true });
    assert.equal(await rollbackConfirmBtn.isDisabled(), true, 'Rollback requires typing "go back"');
    await page.locator('#rollback-confirm-input').fill('go back');
    assert.equal(await rollbackConfirmBtn.isDisabled(), false);
    await rollbackConfirmBtn.click();
    await page.getByRole('heading', { name: 'Activity', exact: true }).waitFor();
    assert.equal(calls.filter(c => c.endpoint === 'rollback').length, 1);

    await page.getByRole('navigation').getByRole('button', { name: 'Services', exact: true }).click();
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
    // Guided container settings: hardware suggestion, catalog search, "On another page" pointer, and Raw JSON toggle
    await page.getByText('Suggestions for this server', { exact: true }).waitFor();
    await page.getByText('Add a setting', { exact: true }).click();
    await page.locator('#cs-search').fill('UPLOAD_LOCATION');
    await page.getByText('On another page', { exact: true }).waitFor();
    await page.locator('#cs-search').fill('FRAMELEAF_LOCAL_URL');
    await page.locator('[data-cs-add-known="FRAMELEAF_LOCAL_URL"]').click();
    await page.getByText('Address at home', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Raw JSON', exact: true }).click();
    assert.match(await page.getByLabel('Settings (JSON)').inputValue(), /America\/Edmonton/);
    await page.getByLabel('Settings (JSON)').fill('');
    await page.getByRole('button', { name: 'Apply settings', exact: true }).click();
    await page.getByText('Enter a JSON object', { exact: true }).waitFor();
    await page.getByLabel('Settings (JSON)').fill('[1]');
    await page.getByRole('button', { name: 'Apply settings', exact: true }).click();
    await page.getByText('Enter a JSON object', { exact: true }).waitFor();
    await page.getByLabel('Settings (JSON)').fill('{"database":{"memory":"2g"}}');
    await page.getByRole('button', { name: 'Apply settings', exact: true }).click();
    await page.getByRole('heading', { name: 'Activity', exact: true }).waitFor();
    const saved = calls.filter(c => c.endpoint === 'container-settings' && c.input).at(-1).input;
    assert.deepEqual(saved.services, { database: { memory: '2g' } }); assert.match(saved.key, /^[a-f0-9-]{36}$/);

    // Database backups: unlock, protected badge, delete non-protected checkpoint, restore review with thumbnailFallback
    await page.getByRole('navigation').getByRole('button', { name: 'Database backups', exact: true }).click();
    await page.getByText('Hyper Backup & Synology snapshots', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Unlock with recovery key', exact: true }).click();
    await page.getByLabel('Recovery key', { exact: true }).fill('fixture recovery key');
    await page.getByRole('button', { name: 'Unlock', exact: true }).click();
    await page.getByText('Protected', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await page.getByLabel('Manager password', { exact: true }).fill('fixture administrator password');
    await page.getByRole('button', { name: 'Delete checkpoint', exact: true }).click();
    await page.getByText('Database checkpoint deleted.', { exact: true }).waitFor();
    assert.equal(calls.find(c => c.endpoint === 'backup-delete').input.id, 'e'.repeat(64));
    await page.getByRole('button', { name: 'Review restore', exact: true }).click();
    await page.locator('input[name="thumbnailFallback"]').check();
    await page.getByRole('dialog').getByRole('button', { name: 'Review restore', exact: true }).click();
    assert.equal(calls.find(c => c.endpoint === 'review-restore').input.thumbnailFallback, true);
    const apply = page.getByRole('button', { name: 'Confirm and continue', exact: true });
    assert.equal(await apply.isDisabled(), true);
    assert.match(await page.locator('.review-json').textContent(), /3434/);
    await page.locator('#review-confirm').check();
    await apply.click();
    await page.getByRole('heading', { name: 'Activity', exact: true }).waitFor();
    assert.equal(calls.filter(c => c.endpoint === 'restore').length, 1);
    assert.match(calls.find(c => c.endpoint === 'restore').input.key, /^[a-f0-9-]{36}$/);

    // Uninstalled setup flows: existing Frameleaf server adopt, photo app import (Beta), Immich import settings, new library
    installation = null;
    await page.getByRole('navigation').getByRole('button', { name: 'Overview', exact: true }).click();
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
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

    // Photo app import (Beta): capture -> inspect -> prepare -> install with approvalToken + bootstrap credentials
    await page.getByRole('navigation').getByRole('button', { name: 'Library setup', exact: true }).click();
    await page.getByRole('button', { name: 'Import from another photo app', exact: true }).click();
    await page.getByRole('button', { name: 'Capture & review', exact: true }).click();
    await page.getByRole('button', { name: 'Continue review', exact: true }).click();
    await page.locator('input[name="loss_0"]').check();
    await page.getByRole('button', { name: 'Prepare import review', exact: true }).click();
    await page.getByLabel('Administrator email', { exact: true }).fill('admin@example.com');
    await page.getByLabel('Administrator password', { exact: true }).fill('import-admin-pass');
    await page.locator('#review-confirm').check();
    await page.getByRole('button', { name: 'Confirm and continue', exact: true }).click();
    await page.getByRole('heading', { name: 'Activity', exact: true }).waitFor();
    const photoInstall = calls.filter(c => c.endpoint === 'install').at(-1).input;
    assert.equal(photoInstall.approvalToken, '33333333-3333-4333-8333-333333333333');
    assert.equal(photoInstall.bootstrap.email, 'admin@example.com');

    await page.getByRole('navigation').getByRole('button', { name: 'Library setup', exact: true }).click();
    await page.getByText('Synology Photos detected', { exact: true }).waitFor();
    await page.locator('[data-pick-synology-photo="/volume1/photo"]').waitFor();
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
    await page.locator('#dialog [data-pick-synology-photo="/volume1/photo"]').click();
    assert.equal(await page.getByLabel('Media folder', { exact: true }).inputValue(), '/volume1/photo');
    await page.getByLabel('Media folder', { exact: true }).selectOption('/volume1/photos');
    assert.equal(await page.getByLabel('Library web port', { exact: true }).inputValue(), '2291');
    assert.equal(await page.getByLabel('Machine learning', { exact: true }).inputValue(), 'true', 'A detected GPU turns machine learning on by default');
    await page.getByLabel('Library web port', { exact: true }).fill('4567');
    await page.getByRole('button', { name: 'Review installation', exact: true }).click();
    const details = await page.locator('.review-json').textContent();
    assert(details.includes('/volume1/photos') && details.includes('4567') && details.includes('"ml": true'));
    assert.equal(calls.filter(call => call.endpoint === 'install').length, 2);
    await page.locator('#review-confirm').check();
    await page.getByRole('button', { name: 'Confirm and continue', exact: true }).click();
    await page.getByRole('heading', { name: 'Activity', exact: true }).waitFor();
    assert.equal(calls.filter(call => call.endpoint === 'install').length, 3);

    await page.getByRole('navigation').getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('heading', { name: 'Synology Reverse Proxy & HTTPS', exact: true }).waitFor();
    await page.getByText(/Upgrade: \$http_upgrade/).waitFor();
    await page.getByText(/Connection: \$connection_upgrade/).waitFor();
    await page.getByText(/client_max_body_size 0/).waitFor();
    await page.getByRole('button', { name: 'Copy Reverse Proxy settings', exact: true }).click();
    await page.locator('#toast').waitFor({ state: 'visible' });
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
    // Same-origin parent window readiness & reconnect postMessage signaling
    const waitFrameMessage = expectedType => page.evaluate(targetType => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${targetType}`)), 5000);
      const frame = document.createElement('iframe');
      const onMessage = event => {
        if (event.origin === location.origin && event.data?.type === targetType) {
          clearTimeout(timer);
          window.removeEventListener('message', onMessage);
          frame.remove();
          resolve(event.data.type);
        }
      };
      window.addEventListener('message', onMessage);
      frame.src = '/frameleaf-manager/';
      document.body.appendChild(frame);
    }), expectedType);
    assert.equal(await waitFrameMessage('frameleaf:manager-ready'), 'frameleaf:manager-ready');
    unavailable = true;
    assert.equal(await waitFrameMessage('frameleaf:manager-reconnecting'), 'frameleaf:manager-reconnecting');
    await page.reload();
    await page.getByText('Manager unavailable: fixture offline', { exact: true }).waitFor();
    assert.equal(await page.locator('#connection').textContent(), 'Manager unavailable');
    assert.deepEqual(errors, []);
    console.log('PASS: native UI authentication, deep-link hash routing, parent postMessage signaling, Synology backup guidance, all views including Server backup, Storage moves, External folders, Database backup deletion, Photo app import, existing server adoption, escaped API values, responsive layout and sign out.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => server.close());
