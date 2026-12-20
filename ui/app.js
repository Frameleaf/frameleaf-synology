'use strict';
const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const H = window.FrameleafManagerHelpers;
const PAGE_SLUGS = {
  overview: 'Overview',
  setup: 'Library setup',
  services: 'Services',
  storage: 'Storage',
  'server-backup': 'Server backup',
  backups: 'Database backups',
  updates: 'Updates',
  activity: 'Activity',
  settings: 'Settings',
};
function pageFromHash(hash = location.hash) {
  const match = /^#page=([a-z0-9-]+)$/i.exec(String(hash || ''));
  if (!match) return null;
  const slug = match[1].toLowerCase();
  return Object.hasOwn(PAGE_SLUGS, slug) ? PAGE_SLUGS[slug] : null;
}
function notifyParent(type) {
  if (window.parent && window.parent !== window) {
    try { window.parent.postMessage({ type }, location.origin); } catch {}
  }
}
const state = {
  page: pageFromHash() || 'Overview',
  dashboard: null,
  csrf: '',
  authenticated: false,
  requestKey: null,
  busy: false,
  polling: false,
  existingServers: [],
  serverBackup: null,
  cloudUsage: null,
  cloudPurge: null,
  cloudLocations: null,
  restoredSettings: null,
  pendingReview: null,
  folderDialog: null,
  inlinePickers: {},
  sbSnapshotBrowser: null,
  photoAppInspect: null,
  drives: null,
  thumbMove: null,
  freshRetry: null,
  containerEditor: null,
  rollbackReview: null,
};
function resetSessionState() {
  state.csrf = '';
  state.authenticated = false;
  state.dashboard = null;
  state.existingServers = [];
  state.serverBackup = null;
  state.cloudUsage = null;
  state.cloudPurge = null;
  state.cloudLocations = null;
  state.restoredSettings = null;
  state.pendingReview = null;
  state.folderDialog = null;
  state.inlinePickers = {};
  state.sbSnapshotBrowser = null;
  state.photoAppInspect = null;
  state.drives = null;
  state.thumbMove = null;
  state.freshRetry = null;
  state.containerEditor = null;
  state.rollbackReview = null;
  state.requestKey = null;
  if ($('#dialog')?.open) $('#dialog').close();
}
function dsmToken() {
  try { return window.parent._S?.('SynoToken') || ''; } catch { return ''; }
}
function splitPair(value) {
  const idx = value.indexOf(':');
  return idx === -1 ? [value, ''] : [value.slice(0, idx), value.slice(idx + 1)];
}
const pages = ['Overview', 'Library setup', 'Services', 'Storage', 'Server backup', 'Database backups', 'Updates', 'Activity', 'Settings'];

const button = (label, action, primary = false, disabled = false, extraClass = '') =>
  `<button type="button" class="btn ${primary ? 'primary' : ''} ${extraClass}" data-action="${esc(action)}" ${disabled ? 'disabled' : ''}>${esc(label)}</button>`;
const panel = (title, body, headActions = '') =>
  `<section class="panel"><div class="panel-head"><h2>${esc(title)}</h2>${headActions ? `<div class="actions">${headActions}</div>` : ''}</div><div class="panel-body">${body}</div></section>`;
const notice = (title, text, warn = false) =>
  `<div class="notice ${warn ? 'warning' : ''}"><div><strong>${esc(title)}</strong><p>${esc(text)}</p></div></div>`;
const badge = (text, tone = '') => `<span class="badge ${tone}">${esc(text)}</span>`;
const field = (label, name, value = '', type = 'text', extra = '', help = '') =>
  `<div class="field"><label for="${esc(name)}">${esc(label)}</label><input id="${esc(name)}" name="${esc(name)}" type="${type}" value="${esc(value)}" ${extra}>${help ? `<small>${esc(help)}</small>` : ''}</div>`;
const pathField = (label, name, value = '', extra = '', help = '') =>
  `<div class="field"><label for="${esc(name)}">${esc(label)}</label><div class="input-row"><input id="${esc(name)}" name="${esc(name)}" type="text" value="${esc(value)}" ${extra}><button type="button" class="btn" data-browse-for="${esc(name)}">Browse</button></div>${help ? `<small>${esc(help)}</small>` : ''}<div class="folder-picker" data-picker-for="${esc(name)}" hidden></div></div>`;
const select = (label, name, choices, selected = undefined) =>
  `<div class="field"><label for="${esc(name)}">${esc(label)}</label><select id="${esc(name)}" name="${esc(name)}" required>${choices.map(([value, text]) => `<option value="${esc(value)}"${selected !== undefined && String(selected) === String(value) ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select></div>`;
const table = (headings, rows) =>
  `<div class="table-wrap"><table><thead><tr>${headings.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const textarea = (label, name, value = '', extra = '', rows = 12) =>
  `<div class="field"><label for="${esc(name)}">${esc(label)}</label><textarea id="${esc(name)}" name="${esc(name)}" rows="${rows}" spellcheck="false" ${extra}>${esc(value)}</textarea></div>`;

const processors = { cuda: 'NVIDIA GPU', rocm: 'AMD GPU', openvino: 'Intel GPU' };
const hasGpu = acceleration => Object.hasOwn(processors, acceleration ?? '');
const processor = acceleration => hasGpu(acceleration) ? processors[acceleration] : 'CPU processing';
const SYNOLOGY_SB_EXCLUSIONS = ['@eaDir/', '#recycle/', '#snapshot/', '@SynoResource', '@SynoEAStream'];
const DEFAULT_SB_SETTINGS = {
  folders: [],
  exclusions: ['*.tmp', 'cache/', 'Cache/', '.Trash-*/', 'node_modules/', ...SYNOLOGY_SB_EXCLUSIONS],
  schedule: { time: '02:00', stop: null },
  limitMbps: null,
  retention: { keepLast: 7, keepDays: 30, keepMonthly: 12 },
};

function localLink(base, port) {
  try {
    const url = new URL(base ?? location.origin);
    if (!['http:', 'https:'].includes(url.protocol) || url.hostname !== location.hostname || url.username || url.password) return '';
    if (port) { url.protocol = 'http:'; url.port = String(port); }
    return url.origin;
  } catch { return ''; }
}
function safeHttpsLink(href) {
  try {
    const url = new URL(href);
    if (url.protocol !== 'https:' || url.username || url.password) return '';
    return url.href;
  } catch { return ''; }
}
const link = (href, text) => href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>` : 'Unavailable';
const json = (form, name) => {
  try {
    const value = JSON.parse(form.elements[name].value);
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {}
  throw new Error('Enter a JSON object');
};
const date = value => value ? new Date(value).toLocaleString() : 'Unavailable';
const bytes = value => Number.isFinite(value) ? `${(value / 1024 ** 3).toFixed(1)} GB` : 'Unavailable';
function fmtSize(value) {
  if (!Number.isFinite(value) || value < 0) return 'Unavailable';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let n = value, i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n >= 10 || i === 0 ? n.toFixed(0) : n.toFixed(1)} ${units[i]}`;
}
function fmtEta(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return 'Calculating…';
  if (seconds < 60) return `${Math.ceil(seconds)}s left`;
  if (seconds < 3600) return `${Math.ceil(seconds / 60)}m left`;
  const h = Math.floor(seconds / 3600), m = Math.ceil((seconds % 3600) / 60);
  return `${h}h ${m}m left`;
}
function browserTimeZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined; } catch { return undefined; }
}
const values = form => Object.fromEntries(new FormData(form));
function toast(message) { $('#toast').textContent = message; $('#toast').hidden = false; }
function dialog(title, body, wide = false) {
  const dlg = $('#dialog');
  dlg.classList.toggle('wide', wide);
  dlg.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${esc(title)}</h2><div class="grow"></div>${button('Close', 'close-dialog')}</div><div class="dialog-body">${body}</div>`;
  if (!dlg.open) dlg.showModal();
}
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function downloadText(text, filename) {
  downloadBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), filename);
}
async function copyText(text) {
  if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); toast('Copied to clipboard.'); return; }
  toast('Select and copy the text from the box.');
}

async function api(path, body, download = false) {
  let response;
  try {
    response = await fetch(path === 'claim' ? '/webman/3rdparty/FrameleafManager/setup.cgi' : `manager-api/${path}`, {
      method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: body === undefined ? {} : {
        'Content-Type': 'application/json',
        'X-CSRF-Token': state.csrf,
        ...(path === 'claim' ? { 'X-SYNO-TOKEN': dsmToken() } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (path === 'status' || path === 'dashboard') notifyParent('frameleaf:manager-reconnecting');
    throw error;
  }
  if (!response.ok) {
    if (path === 'status' || (path === 'dashboard' && response.status === 503)) {
      notifyParent('frameleaf:manager-reconnecting');
    }
    const error = await response.json().catch(() => ({}));
    if (response.status === 401 && state.authenticated) { resetSessionState(); await boot(); }
    const msg = error.code ? H.readableError(error.code, error.detail) : `Manager request failed (${response.status})`;
    const err = new Error(msg);
    err.status = response.status; err.code = error.code || ''; err.detail = error.detail || '';
    throw err;
  }
  const data = download ? await response.blob() : await response.json();
  if (path === 'status') notifyParent('frameleaf:manager-ready');
  return data;
}

async function refresh(renderPage = true) {
  const dashboard = await api('dashboard');
  state.dashboard = dashboard; state.csrf = dashboard.csrf; state.authenticated = true;
  notifyParent('frameleaf:manager-ready');
  if (!dashboard.installation) {
    const discovered = await api('sources').catch(() => null);
    state.existingServers = discovered?.existingServers || [];
  } else state.existingServers = [];
  state.serverBackup = await api('server-backup').catch(() => null);
  $('#connection').textContent = dashboard.host?.available ? `${dashboard.host.name} · Docker connected` : 'Docker unavailable';
  if (renderPage) await render();
}

async function boot() {
  try {
    const status = await api('status');
    try { await refresh(); return; } catch (error) { if (error.status !== 401) throw error; }
    $('#nav').innerHTML = '';
    $('#connection').textContent = status.claimed ? 'Sign in required' : 'Administrator setup required';
    $('#content').innerHTML = `<section class="auth"><img width="150" src="assets/frameleaf-logo-light.svg" alt="Frameleaf"><h1>${status.claimed ? 'Sign in to Manager' : 'Set up Manager administrator'}</h1><p>Manager uses its own administrator account.</p>${status.claimed ? '' : '<p class="small muted">Your signed-in DSM administrator session authorizes this local setup. No Cloud claim key is required.</p>'}<form id="auth-form" data-form="${status.claimed ? 'login' : 'claim'}">${status.claimed ? '' : field('Administrator name', 'name', '', 'text', 'required maxlength="120" autocomplete="username"')}${field('Password', 'password', '', 'password', `required maxlength="256" ${status.claimed ? '' : 'minlength="14"'} autocomplete="${status.claimed ? 'current-password' : 'new-password'}"`)}<div class="actions space-top"><button class="btn primary" type="submit">${status.claimed ? 'Sign in' : 'Create administrator'}</button></div></form></section>`;
  } catch (error) {
    notifyParent('frameleaf:manager-reconnecting');
    $('#connection').textContent = 'Manager unavailable';
    $('#content').textContent = `Manager unavailable: ${error.message}`;
  }
}

// ---------------------------------------------------------------------------
// Reusable Folder Browser (inline inside forms or standalone modal)
// ---------------------------------------------------------------------------
function defaultBrowseStart() {
  const d = state.dashboard;
  return d?.installation?.mounts?.[0]?.source || d?.storageRoots?.[0] || '/volume1';
}
function currentLibraryPort(d = state.dashboard) {
  const install = d?.installation;
  if (install) {
    const currentInst = (d?.installations || []).find(i => i?.current);
    return install.appPort || install.port || currentInst?.appPort || d?.suggestedPort || 2283;
  }
  return d?.suggestedPort || 2283;
}
function synologyReverseProxySummary(port) {
  return [
    'Synology DSM Reverse Proxy settings for Frameleaf Photo Library',
    'DSM location: Control Panel → Login Portal → Advanced → Reverse Proxy → Create',
    'Source: Protocol HTTPS, Hostname photos.yourdomain.com (or yourname.synology.me), Port 443',
    `Destination: Protocol HTTP, Hostname localhost, Port ${port}`,
    'Custom Header: Create → WebSocket (Upgrade: $http_upgrade, Connection: $connection_upgrade)',
    'Certificate: Control Panel → Security → Certificate → Settings → assign Synology Let\'s Encrypt certificate',
    'Large uploads: DSM Reverse Proxy allows large video uploads without extra Nginx tuning (for external proxies, set client_max_body_size 0).',
  ].join('\n');
}
async function discoverSynologyPhotos(roots = []) {
  const candidates = [
    ...(Array.isArray(roots) ? roots : []),
    ...((state.drives?.drives || []).map(dr => dr?.base || dr?.path).filter(Boolean)),
    '/volume1',
    '/volume2',
  ];
  const volumes = [];
  const seen = new Set();
  for (const item of candidates) {
    const match = /^(\/volume\d+)(?:\/|$)/.exec(String(item || '').trim());
    if (match && !seen.has(match[1])) {
      seen.add(match[1]);
      volumes.push(match[1]);
    }
  }
  const shared = [];
  const personal = [];
  const homesRoots = [];
  await Promise.all(volumes.map(async vol => {
    const listing = await api('folders', { path: vol }).catch(() => null);
    const folders = Array.isArray(listing?.folders) ? listing.folders : [];
    const photoEntry = folders.find(f => f?.name === 'photo');
    if (photoEntry) {
      shared.push({ path: photoEntry.path || `${vol}/photo`, volume: vol, kind: 'shared', label: 'Shared Space' });
    }
    const homesEntry = folders.find(f => f?.name === 'homes');
    if (homesEntry) {
      const homesPath = homesEntry.path || `${vol}/homes`;
      homesRoots.push(homesPath);
      const homesListing = await api('folders', { path: homesPath }).catch(() => null);
      const userFolders = (Array.isArray(homesListing?.folders) ? homesListing.folders : [])
        .filter(f => f?.name && !f.name.startsWith('@') && !f.name.startsWith('#'));
      for (const userFolder of userFolders.slice(0, 6)) {
        personal.push({
          path: `${userFolder.path || `${homesPath}/${userFolder.name}`}/Photos`,
          user: userFolder.name,
          volume: vol,
          kind: 'personal',
          label: `${userFolder.name} Personal Space`,
        });
      }
    }
  }));
  return { shared, personal, homesRoots };
}
function synologyPhotosBlock(detected, mode = 'setup') {
  const paths = [...(detected?.shared || []), ...(detected?.personal || [])];
  if (!paths.length && !(detected?.homesRoots || []).length) return '';
  const buttons = paths.map(item =>
    `<button type="button" class="btn" data-pick-synology-photo="${esc(item.path)}" data-synology-photo-mode="${esc(mode)}">${esc(item.path)} (${esc(item.label)})</button>`,
  ).join('');
  const homesNote = (detected?.homesRoots || []).length && !(detected?.personal || []).length
    ? ` Personal Spaces are typically under ${detected.homesRoots.map(h => `${h}/<user>/Photos`).join(', ')}.`
    : '';
  const guidance = mode === 'external'
    ? `Select a detected folder to pre-fill the host path below. Mount read-only to keep Synology Photos untouched — Frameleaf automatically ignores @eaDir sidecar thumbnails.${homesNote}`
    : `Frameleaf ignores @eaDir sidecars automatically. Using a Synology Photos folder as your primary library requires read/write Synology ACL access if moving files; for read-only access without modifying Synology Photos, use External folders instead.${homesNote}`;
  return `<div class="notice"><div class="grow"><strong>Synology Photos detected</strong><p>${esc(guidance)}</p>${buttons ? `<div class="actions small-top">${buttons}</div>` : ''}</div></div>`;
}
function renderFolderListingHtml(listing, mode, targetKey) {
  const canSelect = listing.path && listing.path !== '/';
  const rows = listing.folders.length
    ? listing.folders.map(f => `<div class="browser-row"><button type="button" class="link-btn" data-folder-nav="${esc(mode)}:${esc(targetKey)}" data-path="${esc(f.path)}">📁 ${esc(f.name)}</button></div>`).join('')
    : '<div class="browser-row muted">No subfolders here.</div>';
  return `<div class="crumb">${esc(listing.path)}</div><div class="actions">${listing.parent ? `<button type="button" class="btn" data-folder-nav="${esc(mode)}:${esc(targetKey)}" data-path="${esc(listing.parent)}">Up</button>` : ''}${canSelect ? `<button type="button" class="btn primary" data-folder-pick="${esc(mode)}:${esc(targetKey)}" data-path="${esc(listing.path)}">Use this folder</button>` : ''}${canSelect ? `<button type="button" class="btn" data-folder-mkdir-toggle="${esc(mode)}:${esc(targetKey)}">New folder</button>` : ''}${mode === 'inline' ? `<button type="button" class="btn" data-folder-close="${esc(targetKey)}">Hide</button>` : ''}</div><div class="small-top" data-mkdir-box="${esc(mode)}:${esc(targetKey)}" hidden><div class="input-row"><input type="text" placeholder="New folder name" data-mkdir-input="${esc(mode)}:${esc(targetKey)}" maxlength="255"><button type="button" class="btn primary" data-folder-mkdir="${esc(mode)}:${esc(targetKey)}" data-path="${esc(listing.path)}">Create</button></div></div><div class="browser-list">${rows}</div>${listing.truncated ? '<p class="small muted">Showing the first 500 folders.</p>' : ''}`;
}
async function loadInlineFolderBrowser(inputId, requestedPath) {
  const box = document.querySelector(`[data-picker-for="${CSS.escape(inputId)}"]`);
  if (!box) return;
  const input = document.getElementById(inputId);
  const start = requestedPath || input?.value?.trim() || defaultBrowseStart();
  const listing = await api('folders', { path: start });
  state.inlinePickers[inputId] = listing;
  box.hidden = false;
  box.innerHTML = renderFolderListingHtml(listing, 'inline', inputId);
}
async function openFolderDialog(title, startPath, onChoose, fallbackHint = '') {
  state.folderDialog = { title, startPath: startPath || defaultBrowseStart(), onChoose, fallbackHint };
  try {
    const listing = await api('folders', { path: state.folderDialog.startPath });
    state.folderDialog.listing = listing;
    dialog(title, `${renderFolderListingHtml(listing, 'modal', 'dialog')}<form class="small-top" data-form="folder-manual">${field('Or enter a host folder path directly', 'path', listing.path === '/' ? '' : listing.path, 'text', 'required placeholder="/volume1/shared"')}<button class="btn" type="submit">Use entered path</button></form>`, true);
  } catch (error) {
    dialog(title, `${notice('Folder browser unavailable', `${error.message}. ${fallbackHint || 'Enter the full /volumeN folder path directly.'}`)}<form data-form="folder-manual">${field('Host folder path', 'path', startPath || '/volume1/', 'text', 'required placeholder="/volume1/shared"')}<button class="btn primary" type="submit">Use folder</button></form>`);
  }
}

// ---------------------------------------------------------------------------
// Shared Operational Components
// ---------------------------------------------------------------------------
function operationsTable() {
  const ops = state.dashboard?.operations || [];
  if (!ops.length) return '<p class="muted">No operations recorded yet.</p>';
  return table(
    ['Operation', 'Started', 'State', 'Current step', 'Actions'],
    ops.map(op => {
      const actions = [];
      if (op.state === 'awaiting-review') {
        actions.push(button('Continue review', `photo-app-inspect:${op.id}`, true));
        actions.push(button('Cancel', `photo-app-cancel:${op.id}`, false, false, 'danger'));
      } else if (op.state === 'running' && ['move-library', 'move-thumbnails'].includes(op.kind) && op.canStop !== false) {
        actions.push(button('Stop move', `stop-move:${op.id}`, false, false, 'danger'));
      } else if (['failed', 'interrupted'].includes(op.state)) {
        if (op.error === 'import_bootstrap_credentials_required') {
          actions.push(button('Enter password & retry', `resume-bootstrap:${op.id}`, true));
        } else {
          actions.push(button('Retry', `resume:${op.id}`));
        }
        if (op.canCancel !== false) {
          actions.push(button('Review cancellation', `cancel:${op.id}`));
        }
      }
      if (H.freshRetryable(op)) {
        actions.push(button('Start fresh instead…', `fresh-retry:${op.id}`, true));
      }
      const tone = ['complete', 'done', 'completed'].includes(op.state)
        ? 'ok'
        : ['running', 'awaiting-review'].includes(op.state)
          ? 'warn'
          : ['failed', 'interrupted'].includes(op.state)
            ? 'err'
            : 'muted';
      const stepText = op.error ? H.readableError(op.error) : (H.STEP_LABELS[op.step] || op.step || 'Complete');
      return [esc(H.OPERATION_NAMES[op.kind] || op.kind), esc(date(op.createdAt)), badge(op.state, tone), esc(stepText), actions.join(' ')];
    }),
  );
}
function existingServerPanel() {
  if (!state.existingServers.length) return '';
  const rows = state.existingServers.map(s => [
    esc(`${s.project || s.id.slice(0, 12)} · ${s.version}`),
    esc(`${s.summary?.assets ?? 0} items · ${s.summary?.users ?? 0} users · ${s.summary?.albums ?? 0} albums`),
    esc(s.port ? `Port ${s.port}` : 'Default'),
    button('Add to Manager', `setup:adopt:${s.id}`, true),
  ]);
  return panel('Existing Frameleaf server detected', `<p>An unmanaged Frameleaf Docker server is running on this NAS. Add it to Manager to enable updates, recovery points and monitoring while keeping your photos and original database files untouched.</p><div class="space-top">${table(['Server', 'Library', 'Port', 'Action'], rows)}</div>`);
}
function awaitingPhotoAppPanel() {
  const awaiting = (state.dashboard?.operations || []).filter(op => op.state === 'awaiting-review');
  if (!awaiting.length) return '';
  return panel(
    'Captured photo app awaiting review',
    `<p>A photo app capture is paused and ready for owner mapping and review before importing.</p><div class="space-top">${table(['Operation', 'Started', 'Actions'], awaiting.map(op => [esc(op.id.slice(0, 12)), esc(date(op.createdAt)), `${button('Continue review', `photo-app-inspect:${op.id}`, true)} ${button('Cancel capture', `photo-app-cancel:${op.id}`, false, false, 'danger')}`]))}</div>`,
  );
}
function serverBackupOverviewCard() {
  const sb = state.serverBackup;
  if (!sb || sb.state === 'unavailable') return '';
  const cloudLinked = !sb.cloud || sb.cloud.state === 'linked';
  const needsLook = sb.state === 'on' && !sb.running && (sb.last?.state === 'failed' || H.checkNeedsLook(sb.check));
  const statusBadge = sb.running
    ? badge(sb.running.kind === 'restore' ? 'Restoring…' : sb.running.kind === 'verify' ? 'Checking backups…' : 'Backing up…', 'warn')
    : needsLook
      ? badge('Needs a look', 'warn')
      : sb.state === 'on'
        ? badge('Active', 'ok')
        : cloudLinked ? badge('Off', 'muted') : badge('Not connected', 'muted');
  const checkSummary = H.checkNeedsLook(sb.check) ? H.checkRow(sb.check, code => H.readableError(code), t => date(t)).title : '';
  const detail = sb.running
    ? (sb.running.kind === 'verify'
        ? (sb.running.totalBytes ? `Checking backups · ${Math.min(100, Math.round((100 * sb.running.bytes) / sb.running.totalBytes))}% done` : 'Checking backups…')
        : `${fmtSize(sb.running.bytes)}${sb.running.totalBytes ? ` of ${fmtSize(sb.running.totalBytes)}` : ''} · ${sb.running.files} files`)
    : checkSummary
      ? checkSummary
      : sb.last
        ? `Last backup: ${sb.last.state} (${date(sb.last.at)})${sb.next ? ` · Next: ${date(sb.next)}` : ''}`
        : cloudLinked
          ? 'Connected to Frameleaf Cloud. Choose folders and turn on automatic encrypted backups.'
          : 'Back up folders on this Synology NAS to encrypted Frameleaf Cloud storage.';
  return panel('Server backup', `<div class="row">${statusBadge}<span class="grow">${esc(detail)}</span>${button('Open Server backup', 'page:Server backup')}</div>`);
}

// ---------------------------------------------------------------------------
// Server Backup Page
// ---------------------------------------------------------------------------
function currentSbSettings(sb) {
  const s = sb?.settings || DEFAULT_SB_SETTINGS;
  const tz = s.timeZone || browserTimeZone();
  return {
    folders: [...(s.folders || [])],
    exclusions: [...(s.exclusions || DEFAULT_SB_SETTINGS.exclusions)],
    schedule: { time: (s.schedule?.time || '02:00').slice(0, 5), stop: s.schedule?.stop ? s.schedule.stop.slice(0, 5) : null },
    ...(tz ? { timeZone: tz } : {}),
    limitMbps: s.limitMbps ?? null,
    retention: {
      keepLast: s.retention?.keepLast ?? 7,
      keepDays: s.retention?.keepDays ?? 30,
      keepMonthly: s.retention?.keepMonthly ?? 12,
    },
  };
}
function roleLabel(role) {
  if (role === 'recovery') return 'Database recovery points';
  if (role === 'manager') return 'Manager settings';
  if (role === 'photo-key') return 'Library backup keys';
  return 'Always protected';
}
async function renderServerBackupPage() {
  const sb = await api('server-backup').catch(() => ({ state: 'unavailable' }));
  state.serverBackup = sb;
  if (!sb || sb.state === 'unavailable') {
    return notice('Server backup unavailable', 'This Manager instance does not have a configured Server Backup destination.');
  }
  const cloud = sb.cloud;
  const linked = !cloud || cloud.state === 'linked';
  const hasRuns = (sb.runs || []).some(r => r.kind === 'backup');
  if (linked && !hasRuns) {
    state.restoredSettings = await api('server-backup-restored-settings', {}).then(r => r.restored, () => null);
  } else state.restoredSettings = null;
  if (cloud?.state === 'linked') {
    const [usage, purge] = await Promise.all([
      api('server-backup-cloud-usage', {}).catch(() => null),
      api('server-backup-cloud-purge', {}).then(r => r.purge, () => null),
    ]);
    state.cloudUsage = usage;
    state.cloudPurge = purge;
    if (!cloud.locationId) {
      state.cloudLocations = await api('server-backup-cloud-locations', {}).then(r => r.locations, () => null);
    } else state.cloudLocations = null;
  } else {
    state.cloudUsage = null;
    state.cloudPurge = null;
    state.cloudLocations = null;
  }

  let html = '';

  // 1. Live progress panel when running
  if (sb.running) {
    const pct = sb.running.totalBytes > 0 ? Math.min(100, Math.round((100 * sb.running.bytes) / sb.running.totalBytes)) : 0;
    if (sb.running.kind === 'verify') {
      html += panel(
        'Checking your backups',
        `<div class="row">${badge('Checking', 'warn')}<span>${esc(sb.running.totalBytes ? `${pct}% done` : 'Getting ready…')} · started ${esc(date(sb.running.startedAt))}</span><div class="grow"></div>${button('Stop', 'sb-stop', false, false, 'danger')}</div>${sb.running.totalBytes ? `<div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>` : ''}<p class="small muted">Looking for anything missing or damaged. If a backup is due, it goes first.</p>`,
      );
    } else {
      const speed = sb.running.bytesPerSecond > 0 ? `${fmtSize(sb.running.bytesPerSecond)}/s` : 'Starting…';
      html += panel(
        sb.running.kind === 'restore' ? 'Restore in progress' : 'Server backup in progress',
        `<div class="row">${badge('Running', 'warn')}<span>${esc(sb.running.trigger === 'schedule' ? 'Scheduled run' : 'Manual run')} · started ${esc(date(sb.running.startedAt))}</span><div class="grow"></div>${button('Stop', 'sb-stop', false, false, 'danger')}</div><div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div><p class="small muted">${esc(fmtSize(sb.running.bytes))}${sb.running.totalBytes ? ` of ${esc(fmtSize(sb.running.totalBytes))} (${pct}%)` : ''} · ${esc(sb.running.files)} files · ${esc(speed)} · ${esc(fmtEta(sb.running.secondsLeft))}</p>`,
      );
    }
  }

  // 2. Purge hold warning
  if (state.cloudPurge && ['held', 'purging'].includes(state.cloudPurge.status)) {
    html += `<div class="notice warning"><div class="grow"><strong>Cloud backups scheduled for deletion (${esc(state.cloudPurge.status)})</strong><p>Backups are read-only during the hold until ${esc(date(state.cloudPurge.holdUntil))} and permanently removed by ${esc(date(state.cloudPurge.purgeBy))}.</p>${state.cloudPurge.cancellable ? `<div class="actions small-top">${button('Keep backups (cancel deletion)', 'sb-keep', true)}</div>` : ''}</div></div>`;
  }

  // 3. Restored settings banner (whole-server recovery)
  if (state.restoredSettings) {
    const reachable = state.restoredSettings.folders.filter(f => f.reachable);
    const missing = state.restoredSettings.folders.filter(f => !f.reachable);
    html += panel(
      'Restored backup settings found',
      `<p>Settings from a previous Manager backup were restored (${reachable.length} reachable folder${reachable.length === 1 ? '' : 's'}${missing.length ? `, ${missing.length} not found on this NAS` : ''}).</p><div class="actions space-top">${button('Apply restored settings', 'sb-apply-restored', true, reachable.length === 0)}</div>`,
    );
  }

  // 4. Frameleaf Cloud connection & usage
  if (cloud) {
    if (cloud.state === 'unlinked') {
      html += panel(
        'Frameleaf Cloud',
        `<p>Connect this Synology NAS to Frameleaf Cloud to back up encrypted snapshots off-site. Your recovery key stays on this NAS — Frameleaf Cloud cannot read your files.</p><div class="actions space-top">${button('Connect Frameleaf Cloud', 'sb-cloud-link', true)}</div>`,
      );
    } else if (cloud.state === 'linking') {
      const approveHref = safeHttpsLink(cloud.code?.approveAt || '');
      html += panel(
        'Approve connection on Frameleaf Cloud',
        `<p>Open Frameleaf Cloud in a browser tab and confirm the device code below to connect this NAS:</p><div class="code-big">${esc(cloud.code?.userCode || '')}</div><div class="actions">${approveHref ? `<a class="btn primary" href="${esc(approveHref)}" target="_blank" rel="noopener noreferrer">Open Frameleaf Cloud</a>` : ''}${button('Check approval', 'sb-cloud-check', true)}${button('Start over', 'sb-cloud-link')}</div>`,
      );
    } else {
      const u = state.cloudUsage;
      let usageHtml = '';
      if (u) {
        const pct = u.allowanceBytes > 0 ? Math.min(100, Math.round((100 * u.accountBytesCurrent) / u.allowanceBytes)) : 0;
        usageHtml = `<div class="usage"><div class="row"><span>Cloud storage used (this server: ${esc(fmtSize(u.bytesCurrent))} · account: ${esc(fmtSize(u.accountBytesCurrent))})</span><div class="grow"></div><span>${esc(fmtSize(u.allowanceBytes))} plan</span></div><div class="bar"><span style="width:${pct}%"></span></div>${u.readOnly ? `<p class="small muted">Storage is currently read-only${u.readOnlyReason ? ` (${esc(u.readOnlyReason.replaceAll('_', ' '))})` : ''}.</p>` : ''}</div>`;
      }
      const locationHtml = !cloud.locationId && state.cloudLocations?.length
        ? `<form class="space-top" data-form="sb-location">${select('Choose backup storage region (set once for this server)', 'locationId', state.cloudLocations.map(l => [l.locationId, `${l.city}, ${l.country} (${l.countryCode})`]))}<button class="btn primary" type="submit">Save storage region</button></form>`
        : '';
      const takeoverBanner = cloud.takeover
        ? `<div class="notice warning"><div class="grow"><strong>Takeover request pending</strong><p>Waiting for approval on Frameleaf Cloud to take over backups from another server.</p><div class="actions small-top">${button('Check takeover status', 'sb-takeover-check', true)}</div></div></div>`
        : '';
      html += panel(
        'Frameleaf Cloud',
        `<dl class="kv"><dt>Account</dt><dd>${esc(cloud.account?.label || 'Connected')} (${esc(cloud.account?.email || '')})</dd><dt>Data region</dt><dd>${esc(cloud.account?.dataRegion || 'Unavailable')}</dd><dt>Storage location</dt><dd>${esc(cloud.locationId || 'Not chosen yet')}</dd><dt>Cloud key copy</dt><dd>${cloud.keyCopyAt ? `Stored (${esc(date(cloud.keyCopyAt))})` : 'Off (local key only)'}</dd></dl>${usageHtml}${locationHtml}${takeoverBanner}<div class="actions space-top">${button('Refresh usage', 'refresh')}${button('Replace a previous server', 'sb-takeover-open')}${button('Disconnect Cloud', 'sb-cloud-disconnect-confirm', false, !!sb.running)}${button('Delete cloud backups', 'sb-delete-confirm', false, !!sb.running, 'danger')}</div>`,
      );
    }
  }

  // 5. Recovery key & Cloud key escrow
  if (linked) {
    const keyReady = !!(sb.key?.saved || sb.state === 'on' || (sb.snapshots || []).length > 0);
    const keyWarning = !sb.key?.saved && (sb.state === 'on' || (sb.snapshots || []).length > 0)
      ? notice('Save your Server Backup recovery key', 'Your backups are encrypted with a key that exists only on this NAS. Without it, backups cannot be opened if this NAS fails.', true)
      : '';
    html += panel(
      'Encryption & recovery key',
      `${keyWarning}<dl class="kv"><dt>Recovery key status</dt><dd>${sb.key?.saved ? `Saved (${esc(date(sb.key.savedAt))})` : 'Not confirmed saved yet'}</dd><dt>Locked Cloud key copy</dt><dd>${cloud?.keyCopyAt ? `Enabled (${esc(date(cloud.keyCopyAt))})` : 'Disabled'}</dd></dl><div class="actions space-top">${!sb.key?.saved ? button('Show & save recovery key', 'sb-first-key', true) : button('View recovery key', 'sb-view-key')}${cloud ? (cloud.keyCopyAt ? button('Remove Cloud key copy', 'sb-key-copy-remove') : button('Keep locked key copy in Cloud', 'sb-key-copy-save', false, !keyReady)) : ''}${button('Enter key from another server', 'sb-adopt-key-open')}</div>`,
    );
  }

  // 6. Backup status & controls + Protected folders
  const cfg = currentSbSettings(sb);
  const needsLocation = cloud && cloud.state === 'linked' && !cloud.locationId;
  const mediaRoot = state.dashboard?.installation?.mounts?.find(m => m.target === '/data')?.source;
  const mediaAlreadyAdded = mediaRoot && cfg.folders.includes(mediaRoot);
  const statusSummary = `<div class="stat-grid"><div class="stat-card"><span>Status</span><strong>${sb.state === 'on' ? 'On' : 'Off'}</strong></div><div class="stat-card"><span>Last backup</span><strong>${sb.last ? esc(`${sb.last.state} · ${date(sb.last.at)}`) : 'Never'}</strong></div><div class="stat-card"><span>Next scheduled</span><strong>${sb.next ? esc(date(sb.next)) : 'Off'}</strong></div><div class="stat-card"><span>Snapshots</span><strong>${(sb.snapshots || []).length}</strong></div></div>${sb.last?.error ? notice('Last backup problem', H.readableError(sb.last.error), true) : ''}`;
  const primaryActions = `<div class="actions space-top">${sb.state === 'on' ? `${button('Back up now', 'sb-run', true, !!sb.running || !linked || needsLocation)}${button('Turn off', 'sb-turn-off', false, !!sb.running)}` : button('Turn on Server Backup', 'sb-turn-on', true, !!sb.running || !linked || needsLocation || cfg.folders.length === 0)}${button('Edit schedule & retention', 'sb-settings-open', false, !!sb.running)}</div>`;
  html += panel('Backup status', statusSummary + primaryActions);

  // 6b. Weekly & on-demand backup integrity check (FL-2028)
  if (linked) {
    const checking = sb.running?.kind === 'verify';
    const checked = H.checkRow(sb.check, code => H.readableError(code), t => date(t));
    const checkBtn = button(checking ? 'Checking…' : 'Check now', 'sb-check', false, !!sb.running || sb.state !== 'on' || !(sb.snapshots || []).length);
    html += panel(
      'Backup check',
      `<div class="row">${badge(checked.tone === 'warning' ? 'Needs attention' : 'OK', checked.tone === 'warning' ? 'warn' : 'ok')}<div class="grow"><strong>${esc(checked.title)}</strong><p class="small muted">${esc(checked.detail)}</p></div>${checkBtn}</div>`,
    );
  }

  const folderRows = [
    ...(sb.folders || []).filter(f => f.kind === 'manager').map(f => [
      `<span class="mono">${esc(f.path)}</span>`,
      badge(roleLabel(f.role), 'muted'),
      esc(Number.isFinite(f.files) ? `${f.files} files · ${fmtSize(f.bytes)}` : 'Included automatically'),
      '',
    ]),
    ...cfg.folders.map((folderPath, idx) => {
      const info = (sb.folders || []).find(f => f.kind === 'folder' && f.path === folderPath);
      return [
        `<span class="mono">${esc(folderPath)}</span>`,
        badge('Selected folder', 'ok'),
        esc(Number.isFinite(info?.files) ? `${info.files} files · ${fmtSize(info.bytes)}` : 'Ready'),
        button('Remove', `sb-folder-remove:${idx}`, false, !!sb.running, 'danger'),
      ];
    }),
  ];
  const folderHeadActions = `${button('Add folder', 'sb-folder-add', true, !!sb.running)}${mediaRoot && !mediaAlreadyAdded ? button('Add library media', 'sb-folder-add-media', false, !!sb.running) : ''}`;
  html += panel(
    'Protected folders',
    `<p class="small muted">Manager automatically protects database recovery points, Manager settings, and library identity keys. Add any shared folders on your Synology volumes below.</p><div class="space-top">${folderRows.length ? table(['Folder', 'Scope', 'Last size', 'Action'], folderRows) : '<p class="muted">No folders selected yet. Add at least one folder before turning Server Backup on.</p>'}</div>`,
    folderHeadActions,
  );

  // 7. Schedule & retention overview
  html += panel(
    'Schedule, exclusions & retention',
    `<dl class="kv"><dt>Daily start time</dt><dd>${esc(cfg.schedule.time)}${cfg.schedule.stop ? ` (stop at ${esc(cfg.schedule.stop)})` : ''}${cfg.timeZone ? ` · ${esc(cfg.timeZone)}` : ''}</dd><dt>Weekly check</dt><dd>Every week, after Sunday’s backup, Manager checks that nothing is missing and reads back a sample.</dd><dt>Upload bandwidth limit</dt><dd>${cfg.limitMbps ? `${esc(cfg.limitMbps)} Mbps` : 'Unlimited'}</dd><dt>Retention</dt><dd>Keep last ${esc(cfg.retention.keepLast)}, ${esc(cfg.retention.keepDays)} daily, ${esc(cfg.retention.keepMonthly)} monthly</dd><dt>Exclusions</dt><dd class="mono">${esc(cfg.exclusions.join(', ') || 'None')}</dd></dl>`,
    button('Edit settings', 'sb-settings-open', false, !!sb.running),
  );

  // 8. Snapshots & Restore
  const snaps = sb.snapshots || [];
  html += panel(
    'Snapshots & restore',
    snaps.length
      ? table(
          ['Snapshot', 'Created', 'Restore'],
          snaps.map(s => [
            `<span class="mono">${esc(s.key)}</span>`,
            esc(date(s.time)),
            `<div class="actions">${button('Browse files', `sb-browse:${s.key}`, true, !!sb.running)}${button('Restore folders', `sb-contents:${s.key}`, false, !!sb.running)}</div>`,
          ]),
        )
      : '<p class="muted">No encrypted snapshots stored yet. Run a backup or enter a recovery key from another server.</p>',
  );

  // 9. Run History
  const runs = sb.runs || [];
  html += panel(
    'Backup, check & restore history',
    runs.length
      ? table(
          ['Job', 'Trigger', 'Started', 'State', 'Details'],
          runs.map(r => {
            const tone = r.state === 'done' ? 'ok' : r.state === 'running' ? 'warn' : r.state === 'failed' ? 'err' : 'muted';
            let summary = r.error ? H.readableError(r.error) : '';
            if (r.outcome?.kind === 'backup') {
              summary = `${r.outcome.files} files · ${fmtSize(r.outcome.storedBytes)} stored${r.outcome.problems ? ` · ${r.outcome.problems} warnings` : ''}${r.outcome.removed ? ` · ${r.outcome.removed} pruned` : ''}${r.outcome.notThinned ? ' · older backups couldn’t be cleared out' : ''}`;
            } else if (r.outcome?.kind === 'restore') {
              summary = `${r.outcome.files} files · ${fmtSize(r.outcome.bytes)} restored${r.outcome.movedAside ? ` · ${r.outcome.movedAside} existing moved aside` : ''}`;
            } else if (r.outcome?.kind === 'verify') {
              summary = H.unsoundBackups(r.outcome)
                ? `Check found a problem · ${H.checkFindings(r.outcome)}`
                : `${r.outcome.snapshots === 1 ? 'Your backup is' : `All ${r.outcome.snapshots} backups are`} complete`;
            }
            const jobLabel = r.kind === 'verify' ? 'Check' : r.kind === 'restore' ? 'Restore' : 'Backup';
            return [esc(jobLabel), esc(r.trigger === 'schedule' ? 'Scheduled' : 'Manual'), esc(date(r.startedAt)), badge(r.state, tone), esc(summary || '—')];
          }),
        )
      : '<p class="muted">No Server Backup runs recorded yet.</p>',
  );

  return html;
}

// ---------------------------------------------------------------------------
// Storage Page
// ---------------------------------------------------------------------------
async function renderStoragePage() {
  const d = state.dashboard, install = d.installation;
  const disks = await api('storage');
  const diskRows = disks.map(disk => {
    const uses = Array.isArray(disk.uses) && disk.uses.length ? disk.uses.join(', ') : 'storage';
    const status = disk.measurable === false
      ? badge('Not measurable', 'muted')
      : disk.lowOnSpace === true
        ? badge('Low space', 'err')
        : disk.availableBytes !== null ? badge('OK', 'ok') : badge('Unavailable', 'muted');
    return [esc(disk.path), esc(uses), esc(bytes(disk.totalBytes)), esc(bytes(disk.availableBytes)), status];
  });
  let html = panel('Mounted folders', table(['Host folder', 'Use', 'Total', 'Available', 'Status'], diskRows));

  if (install) {
    const [usage, retainedDbs] = await Promise.all([
      api('storage-usage').catch(() => null),
      api('retained-databases').catch(() => []),
    ]);
    const drives = usage?.drives || state.drives?.drives || [];
    const driveTag = folderPath => {
      const hint = H.driveHint(folderPath, drives);
      return hint ? `<small>${esc(hint.text)}</small>` : '';
    };
    const runningLibraryMove = (d.operations || []).find(op => op.kind === 'move-library' && op.state === 'running' && op.canStop !== false);
    const runningThumbMove = (d.operations || []).find(op => op.kind === 'move-thumbnails' && op.state === 'running' && op.canStop !== false);
    if (usage) {
      const thumbMissing = usage.thumbnails?.missing === true;
      const dbSuggest = usage.suggestions?.database?.status === 'found' ? `Faster drive available: ${usage.suggestions.database.drive.path}` : '';
      const thumbSuggest = usage.suggestions?.thumbs?.status === 'found' ? `Faster drive available: ${usage.suggestions.thumbs.drive.path}` : '';
      const thumbNote = thumbMissing
        ? 'Frameleaf can’t start without this drive. Put thumbnails back with your photos to rebuild them; developed versions, restorations and creator pictures on the missing drive can’t be made again.'
        : usage.thumbnails?.own
          ? 'If this drive fails, Frameleaf can make new thumbnails from your photos, but not developed versions, restorations and creator pictures kept with them.'
          : '';
      const mediaPath = usage.media?.path || install.mounts?.[0]?.source;
      const thumbPath = usage.thumbnails?.path || 'With photos';
      const dbPath = install.databasePath || usage.database?.path;
      const rows = [
        [
          'Photos & videos',
          `<span class="mono">${esc(mediaPath)}</span>${driveTag(mediaPath)}`,
          esc(usage.media?.bytes !== null && usage.media?.bytes !== undefined ? fmtSize(usage.media.bytes) : 'Unavailable'),
          runningLibraryMove ? button('Stop move', `stop-move:${runningLibraryMove.id}`, false, false, 'danger') : button('Move library', 'storage-move-library'),
        ],
        [
          'Thumbnails',
          `<span class="mono">${esc(thumbPath)}</span>${usage.thumbnails?.own ? ' ' + badge('Own folder', 'ok') : ' ' + badge('With photos', 'muted')}${thumbMissing ? ' ' + badge('Drive missing', 'err') : ''}${driveTag(usage.thumbnails?.path)}${thumbSuggest ? `<small>${esc(thumbSuggest)}</small>` : ''}${thumbNote ? `<small>${esc(thumbNote)}</small>` : ''}`,
          esc(usage.thumbnails?.bytes !== null && usage.thumbnails?.bytes !== undefined ? `${fmtSize(usage.thumbnails.bytes)}${usage.thumbnails.files !== null ? ` (${usage.thumbnails.files} files)` : ''}` : 'Measuring…'),
          runningThumbMove
            ? button('Stop move', `stop-move:${runningThumbMove.id}`, false, false, 'danger')
            : thumbMissing
              ? button('Put thumbnails back with photos', 'storage-thumbs-home', true)
              : button('Move thumbnails', 'storage-move-thumbs'),
        ],
        [
          'Database',
          `<span class="mono">${esc(dbPath)}</span>${driveTag(dbPath)}${dbSuggest ? `<small>${esc(dbSuggest)}</small>` : ''}`,
          esc(usage.database?.bytes !== null && usage.database?.bytes !== undefined ? fmtSize(usage.database.bytes) : 'Unavailable'),
          button('Move database', 'storage-move-db'),
        ],
      ];
      html += panel('Library storage', table(['Component', 'Location', 'Size', 'Actions'], rows), button('External folders', 'external-folders'));
    } else {
      html += notice('Database storage', `Current PostgreSQL directory: ${install.databasePath}. Earlier directories remain available for recovery.`);
      html += notice('Media locations', install.mounts.map(m => `${m.source} → ${m.target}${m.readOnly ? ' (read only)' : ''}`).join('\n'));
    }
    if (Array.isArray(retainedDbs) && retainedDbs.length) {
      html += panel(
        'Retained database folders',
        `<p class="small muted">Earlier PostgreSQL directories kept after database moves or restores. Remove them only once you are sure your current library is healthy.</p><div class="space-top">${table(['Folder', 'On disk', 'Action'], retainedDbs.map(r => [`<span class="mono">${esc(r.path)}</span>`, r.present ? badge('Present', 'warn') : badge('Removed', 'muted'), button('Remove', `remove-retained-db:${r.path}`, false, !r.present, 'danger')]))}</div>`,
      );
    }
    if ((d.retainedMedia || []).length) {
      html += panel(
        'Retained original library copies',
        table(
          ['Original folder (retained)', 'Switched to'],
          d.retainedMedia.map(m => [
            `<span class="mono">${esc(m.source || m.previous || m.path || '')}</span>`,
            `<span class="mono">${esc(m.destination || 'Current folder')}</span>`,
          ]),
        ) + '<p class="small muted small-top">New writes go to the current folder. Do not switch back to an old copy without another verified move or complete restore.</p>',
      );
    }
  } else {
    html += notice('Database storage', `Detected database parent: ${d.databaseStorage?.suggestedPath || 'Unavailable'}`);
    html += notice('Media locations', (d.storageRoots || []).join('\n'));
  }
  html += notice(
    'Synology Hyper Backup & Btrfs snapshots',
    'Point Hyper Backup or Btrfs snapshots at your original photos folder and encrypted database backups folder—never at the live PostgreSQL database directory while Frameleaf is running.',
  );
  return html;
}

// ---------------------------------------------------------------------------
// Main Render
// ---------------------------------------------------------------------------
async function render() {
  const d = state.dashboard, install = d.installation;
  $('#nav').innerHTML = pages.map(page =>
    `<button type="button" class="nav-item ${state.page === page ? 'active' : ''}" data-action="page:${page}" ${state.page === page ? 'aria-current="page"' : ''}>${esc(page)}</button>`,
  ).join('');
  let body = '';

  if (state.page === 'Overview') {
    body = panel(
      install?.name || 'Frameleaf library',
      install
        ? `<dl class="kv"><dt>Release</dt><dd>${esc(install.release)}</dd><dt>Photos and videos</dt><dd>${esc(d.summary?.assets ?? 'Unavailable')}</dd><dt>Albums</dt><dd>${esc(d.summary?.albums ?? 'Unavailable')}</dd><dt>Users</dt><dd>${esc(d.summary?.users ?? 'Unavailable')}</dd></dl><div class="actions space-top">${button('Open library', 'open-library', true, !d.appUrl)}${button('Library setup', 'page:Library setup')}${button('Refresh', 'refresh')}</div>`
        : `<p>Create a new library, add an existing Docker Frameleaf server, import an Immich, Noodle Gallery, or other photo app library, or restore an encrypted database backup.</p><div class="space-top">${button('Library setup', 'page:Library setup', true)}</div>`,
    );
    if (!install) body = existingServerPanel() + awaitingPhotoAppPanel() + body;
    const unhealthy = (d.services || []).filter(s => !s.running || s.health === 'unhealthy');
    if (install && unhealthy.length) {
      body += notice('Services need attention', `${unhealthy.map(s => `${s.service} (${!s.running ? 'stopped' : 'not answering'})`).join(', ')}. Inspect Services for logs and controls.`, true);
    }
    if (d.rollback?.check?.state === 'attention') {
      const targetVersion = String(d.rollback.to || d.rollback.previous || '').replace(/^frameleaf-v?/, '');
      body += `<div class="notice warning"><div class="grow"><strong>Something looks different since the update</strong><p>${esc(H.libraryCheckSummary(d.rollback.check.findings))} Going back to ${esc(targetVersion)} is available on Updates.</p><div class="actions small-top">${button('Open Updates', 'page:Updates', true)}</div></div></div>`;
    }
    if (d.librarySetup && !d.onboardingFinished) {
      body += notice('Library preparation', `Current phase: ${d.librarySetup.phase || 'Unavailable'}. Setup finishes only when the server confirms readiness.`);
    }
    const regen = H.regenerationPresentation(d.librarySetup?.regeneration);
    if (regen) {
      body += notice(regen.label, regen.detail, regen.attention);
    }
    if ((d.otherWriters || []).length) {
      body += notice('Other containers writing to library folders', d.otherWriters.map(w => typeof w === 'string' ? w : `${w.name || w.container || 'Container'}: ${w.path || w.source || ''}`).join(', '), true);
    }
    if (d.autoUpdateFailure) {
      body += notice('Automatic update could not start', `${H.readableError(d.autoUpdateFailure.code)} (${date(d.autoUpdateFailure.at)})`, true);
    }
    if (d.importedGallery?.counts) {
      const c = d.importedGallery.counts;
      const skipped = d.importedGallery.notImported?.length ? ` Not imported: ${d.importedGallery.notImported.join(', ')}.` : '';
      body += notice('Noodle Gallery import summary', `Carried ${c.spaces ?? 0} spaces, ${c.members ?? 0} members, ${c.spacePhotos ?? 0} space photos, ${c.people ?? 0} people, ${c.favourites ?? 0} favourites, and ${c.pets ?? 0} pets.${skipped}`);
    }
    if ((d.retainedMedia || []).length) {
      body += notice('Previous library folder retained', d.retainedMedia.map(m => `${m.source || m.previous || ''} → ${m.destination || 'current folder'}`).join('; ') + '. Inspect Storage for details.');
    }
    body += serverBackupOverviewCard();
    const hostInfo = H.hostOf(d.host);
    body += panel('Processing', `<p><strong>${esc(processor(d.host?.acceleration))}</strong></p><p class="small muted">${hasGpu(d.host?.acceleration) ? 'Detected on this server.' : 'No supported graphics card detected.'}${install?.ml ? (hasGpu(d.host?.acceleration) ? ' Machine learning uses it.' : ' Machine learning runs on the CPU.') : ''}${hostInfo ? ` (${hostInfo.cores} cores · ${hostInfo.memoryGb} GB memory)` : ''}</p>`);
    const others = (d.installations || []).filter(item => !item.current);
    if (others.length) {
      body += panel('Other libraries on this server', table(['Library', 'Status', 'Open', 'Manager'], others.map(item => [esc(item.name), item.running ? 'Running' : 'Stopped', item.appPort ? link(localLink(state.dashboard.appUrl, item.appPort), `Port ${item.appPort}`) : 'Unavailable', link(localLink(item.managerUrl), 'Open Manager')])));
    }
    body += panel('Recent activity', operationsTable());
  }

  if (state.page === 'Library setup') {
    if (install) {
      const setup = d.librarySetup;
      const regen = H.regenerationPresentation(setup?.regeneration);
      body = panel('Your library', `<p>Open the library to complete its administrator and processing setup. Follow the native app's server-link flow.</p><div class="actions space-top">${button('Open library', 'open-library', true, !d.appUrl)}${button('Refresh preparation', 'retry-setup')}${button('Finish setup', 'finish-setup', true, !setup?.canFinish)}${d.onboardingFinished ? '' : button('Skip setup', 'skip-setup')}</div>`)
        + notice('Library preparation', `Current phase: ${setup?.phase || 'Unavailable'}`)
        + (regen ? notice(regen.label, regen.detail, regen.attention) : '')
        + panel('Your details', `<form data-form="profile">${field('First name', 'firstName', d.profile?.firstName, 'text', 'required maxlength="80"')}${field('Last name', 'lastName', d.profile?.lastName, 'text', 'maxlength="80"')}${field('Email', 'email', d.profile?.email, 'email', 'required')}${select('Frameleaf account', 'account', [['local', 'Keep these details locally'], ['existing', 'I have a Frameleaf account'], ['create', 'Create a Frameleaf account']], d.profile?.account || 'local')}<button class="btn primary" type="submit">Save details</button></form>`);
    } else {
      const [releases, synologyPhotos] = await Promise.all([
        api('releases'),
        discoverSynologyPhotos(d.storageRoots || []),
      ]);
      body = existingServerPanel()
        + awaitingPhotoAppPanel()
        + panel(
          'Set up your library',
          `<div class="actions">${button('Create a new library', 'setup:install', true)}${state.existingServers.length ? button('Add existing Frameleaf server', 'setup:adopt') : ''}${button('Import an Immich library', 'setup:import')}${button('Import from another photo app', 'photo-apps')}${button('Restore a database backup', 'page:Database backups')}${button('Import settings', 'source-list')}</div><p class="small muted space-top">Before importing from Immich or Noodle Gallery, you can review or adjust the server settings Manager copies. Other self-hosted photo apps (PhotoPrism, Photoview, PiGallery2, Lychee, Nextcloud, Piwigo, LibrePhotos, and Ente Photos exports) are supported in Beta.</p>`,
        )
        + synologyPhotosBlock(synologyPhotos, 'setup')
        + notice('Available releases', releases.length ? releases.map(r => r.tag).join(', ') : 'No authenticated application releases are currently offered. Setup requires an eligible release.');
    }
  }

  if (state.page === 'Services') {
    body = panel(
      'Managed services',
      `<div class="toolbar">${button('Start', 'control:start', false, !install)}${button('Stop', 'control:stop', false, !install)}${button('Restart', 'control:restart', false, !install)}${button('Refresh', 'refresh')}${button('Container settings', 'containers', false, !install)}${button('External folders', 'external-folders', false, !install)}${button('Check connections', 'diagnostics', false, !install)}${button('Download report', 'diagnostics-report', false, !install)}</div>${table(['Service', 'Status', 'Health', 'Log'], (d.services || []).map(service => [esc(service.service), service.running ? badge('Running', 'ok') : badge('Stopped', 'muted'), esc(service.health === 'unknown' ? 'Not verified' : service.health), button('View log', `logs:${service.id}`)]))}`,
    );
  }

  if (state.page === 'Storage') {
    body = await renderStoragePage();
  }

  if (state.page === 'Server backup') {
    body = await renderServerBackupPage();
  }

  if (state.page === 'Database backups') {
    const status = await api('backup-status');
    const protectedSet = new Set(status.protected || []);
    body = notice('Database-only backups', 'Encrypted checkpoints include the database and recovery configuration. Photos, videos and external libraries are excluded. For full encrypted off-site backups of folders on this NAS, use Server backup.')
      + panel('Backup repository', `<p>${status.unlocked ? badge('Unlocked', 'ok') : badge('Locked or not configured', 'muted')}</p><div class="actions space-top">${button('Create backup', 'control:backup', true, !install)}${button('Unlock with recovery key', 'unlock')}${button('Export recovery key', 'download:backup-key')}</div>`);
    if (status.unlocked) {
      const snapshots = await api('backups');
      body += panel(
        'Canonical checkpoints',
        snapshots.length
          ? table(
              ['Checkpoint', 'Created', 'Status', 'Actions'],
              snapshots.map(snapshot => {
                const isProtected = protectedSet.has(snapshot.id);
                return [
                  `<span class="mono">${esc(snapshot.id.slice(0, 12))}</span>`,
                  esc(date(snapshot.time)),
                  isProtected ? badge('Protected', 'ok') : badge('Standard', 'muted'),
                  `<div class="actions">${button('Review restore', `restore:${snapshot.id}`)}${isProtected ? '' : button('Delete', `backup-delete:${snapshot.id}`, false, false, 'danger')}</div>`,
                ];
              }),
            )
          : '<p class="muted">No database checkpoints in this repository yet.</p>',
      );
    }
    body += notice(
      'Hyper Backup & Synology snapshots',
      'These encrypted database snapshots are safe to copy off-NAS with Synology Hyper Backup or Btrfs snapshots. Avoid backing up live PostgreSQL data files directly.',
    );
  }

  if (state.page === 'Updates') {
    const releases = await api('releases');
    const auto = d.autoUpdate !== false;
    const rb = d.rollback;
    const rbTarget = rb?.to || rb?.previous || '';
    const rbAvailable = Boolean(rb && (rb.to || rb.available));
    const rbAttention = rbAvailable && rb.check?.state === 'attention';
    const rollbackLead = rbAttention
      ? `<div class="notice warning"><div class="grow"><strong>Something looks different since the update</strong><p>${esc(H.libraryCheckSummary(rb.check.findings))} You can go back to ${esc(rbTarget.replace(/^frameleaf-v?/, ''))} until ${esc(date(rb.until))}.</p><div class="actions small-top">${button('Review rollback', 'review-rollback', true)}</div></div></div>`
      : '';
    const rollback = rbAvailable && !rbAttention
      ? panel('Go back to previous release', `<p>Previous release: ${esc(rbTarget)}. Available until ${esc(date(rb.until))}.${rb.check?.state === 'ok' ? ' Post-update library check passed.' : ''}</p><div class="actions space-top">${button('Review rollback', 'review-rollback')}</div>`)
      : '';
    const latestNotes = releases[0]?.notes ? `<div class="release-notes">${esc(releases[0].notes)}</div>` : '';
    body = rollbackLead
      + panel('Current release', `<div class="row"><strong class="grow">${esc(install?.release || 'No library installed')}</strong>${button('Check now', 'refresh')}</div>${latestNotes}`)
      + (d.autoUpdateFailure ? notice('Last automatic update check failed', `${H.readableError(d.autoUpdateFailure.code)} (${date(d.autoUpdateFailure.at)})`, true) : '')
      + panel('Automatic updates', `<p>${auto ? 'Automatic updates are enabled.' : 'Automatic updates are disabled.'}</p><div class="actions space-top">${button(auto ? 'Disable automatic updates' : 'Enable automatic updates', `auto-update:${auto ? 'false' : 'true'}`, false, !install)}</div>`)
      + rollback
      + panel('Eligible releases', releases.length ? table(['Release', 'Published', 'Action'], releases.map(release => [esc(release.tag) + (release.notes ? `<small>${esc(release.notes.split('\n')[0].slice(0, 110))}</small>` : ''), esc(date(release.publishedAt)), button('Review update', `update:${release.tag}`, false, !install || install.release === release.tag)])) : '<p>No eligible application releases are currently offered.</p>');
  }

  if (state.page === 'Activity') {
    body = panel('Operation history', operationsTable());
  }

  if (state.page === 'Settings') {
    const libraryPort = currentLibraryPort(d);
    const reverseProxyHtml = `<p class="small muted">Configure HTTPS access in DSM under <strong>Control Panel → Login Portal → Advanced → Reverse Proxy</strong>:</p>`
      + `<dl class="kv small-top">`
      + `<dt>Library port</dt><dd class="mono">${esc(libraryPort)}</dd>`
      + `<dt>Source</dt><dd>HTTPS · <code>photos.yourdomain.com</code> (or <code>yourname.synology.me</code>) · Port <code>443</code></dd>`
      + `<dt>Destination</dt><dd>HTTP · <code>localhost</code> · Port <code>${esc(libraryPort)}</code></dd>`
      + `<dt>Custom Header</dt><dd>Click <strong>Create → WebSocket</strong> (<code>Upgrade: $http_upgrade</code>, <code>Connection: $connection_upgrade</code>)</dd>`
      + `<dt>Certificate</dt><dd>Assign your Synology Let’s Encrypt certificate under <strong>Control Panel → Security → Certificate → Settings</strong></dd>`
      + `</dl>`
      + `<p class="small muted small-top">DSM Reverse Proxy allows large video uploads without extra Nginx tuning. If you place an external reverse proxy in front of Frameleaf, set <code>client_max_body_size 0</code>.</p>`
      + `<div class="actions space-top">${button('Copy Reverse Proxy settings', 'copy-synology-proxy')}</div>`;
    body = panel('Manager administrator', `<p>${esc(d.administrator?.name)}</p><div class="actions space-top">${button('Change administrator', 'administrator')}${button('Sign out', 'logout')}</div>`)
      + panel('Access', `<dl class="kv"><dt>Manager HTTPS</dt><dd>${esc(d.managerOrigin)}</dd><dt>Host</dt><dd>${esc(d.host?.name)}</dd><dt>Database backups</dt><dd>${esc(d.backupRoot)}</dd></dl>`)
      + panel('Synology Reverse Proxy & HTTPS', reverseProxyHtml)
      + panel('Recovery', `${button('Export protected configuration', 'download:export')}`);
  }

  $('#content').innerHTML = `<div class="page-head"><h1>${esc(state.page)}</h1></div>${body}`;
  if (state.page === 'Storage' && state.freshRetry) {
    const retry = state.freshRetry;
    state.freshRetry = null;
    await openThumbMoveReview(retry.root, !!retry.exact, true, retry.from || '');
  }
}

// ---------------------------------------------------------------------------
// Library Setup & Photo App Import Dialogs
// ---------------------------------------------------------------------------
async function setup(kind, preselectedId = '', preselectedMediaPath = '') {
  const releases = await api('releases');
  if (!releases.length) throw new Error('No eligible application release is available');
  const d = state.dashboard;
  const discovered = kind === 'import' || kind === 'adopt' ? await api('sources') : null;
  if (kind === 'import' && !discovered.sources.length) throw new Error('No supported Immich or Noodle Gallery source was found');
  if (kind === 'adopt') {
    const servers = discovered.existingServers || [];
    state.existingServers = servers;
    if (!servers.length) throw new Error('No existing unmanaged Frameleaf server was found');
    const chosen = servers.find(s => s.id === preselectedId) || servers[0];
    const matching = releases.find(r => r.tag === `frameleaf-${chosen.version}`);
    const orderedReleases = matching ? [matching, ...releases.filter(r => r.tag !== matching.tag)] : releases;
    const mlDefault = typeof chosen.ml === 'boolean' ? chosen.ml : hasGpu(d.host?.acceleration);
    dialog(
      'Add existing Frameleaf server',
      `<form data-form="review" data-kind="adopt">${field('Library name', 'name', chosen.project || 'My library', 'text', 'required maxlength="120"')}${select('Release', 'tag', orderedReleases.map(r => [r.tag, r.tag]))}${select('Existing Frameleaf server', 'sourceId', servers.map(s => [s.id, `${s.project || s.id.slice(0, 12)} · ${s.version}`]), chosen.id)}${pathField('Database parent folder', 'databaseRoot', d.databaseStorage?.suggestedPath, 'required')}${field('Library web port', 'port', String(chosen.port ?? d.suggestedPort ?? 2283), 'number', 'required min="1024" max="65535"')}${select('Machine learning', 'ml', [['true', 'Enabled'], ['false', 'Disabled']], mlDefault ? 'true' : 'false')}<p class="small muted">Processing: ${esc(processor(d.host?.acceleration))}</p>${notice('Preserve original storage', 'Manager stops the unmanaged containers without deleting them, copies the database into managed PostgreSQL storage, creates an encrypted recovery point, and keeps your media folders in place.')}<button class="btn primary" type="submit">Review takeover</button></form>`,
    );
    return;
  }
  const mediaChoices = (d.storageRoots || []).map(path => [path, path]);
  if (preselectedMediaPath && !mediaChoices.some(([p]) => p === preselectedMediaPath)) {
    mediaChoices.push([preselectedMediaPath, preselectedMediaPath]);
  }
  let synologyPhotos = null;
  if (kind === 'install') {
    state.drives = await api('drives').catch(() => null);
    synologyPhotos = await discoverSynologyPhotos(d.storageRoots || []);
  }
  const dbSuggestion = state.drives?.database?.status === 'found' ? ` Suggested fast drive: ${state.drives.database.drive.path}.` : '';
  const thumbsSuggestion = state.drives?.thumbs?.status === 'found' ? ` Suggested fast drive: ${state.drives.thumbs.drive.path}.` : '';
  let sourceReviewHtml = '';
  if (kind === 'import' && discovered.sources[0]) {
    const rev = await api('source-review', { sourceId: discovered.sources[0].id }).catch(() => null);
    if (rev?.backup) {
      sourceReviewHtml = notice(
        'Source database backup',
        rev.backup.action === 'reuse'
          ? `Reuses verified backup ${rev.backup.name} (${date(rev.backup.takenAt)}).`
          : 'Manager will create a fresh verified database backup before importing.',
      );
    }
  }
  const galleryPreview = kind === 'import'
    ? discovered.sources.filter(s => s.gallery).map(s => {
        if (s.gallery.readable === false) {
          return notice(`${s.product || 'Noodle Gallery'} preview`, 'Could not read Noodle Gallery extras right now. Your Immich-compatible library can still be checked again.', true);
        }
        const c = s.gallery.counts || {};
        const skipped = s.gallery.notImported?.length ? ` Stays behind: ${s.gallery.notImported.join(', ')}.` : '';
        const spaceList = (s.gallery.spaces || []).slice(0, 4).map(sp => `${sp.name} (${sp.members} members, ${sp.photos} photos)`).join('; ');
        return notice(`${s.product} preview (${s.project || s.id.slice(0, 12)})`, `Comes across: ${c.spaces ?? 0} spaces, ${c.members ?? 0} members, ${c.spacePhotos ?? 0} space photos, ${c.people ?? 0} people, ${c.favourites ?? 0} favourites, and ${c.pets ?? 0} pets.${spaceList ? ` Spaces: ${spaceList}.` : ''}${skipped}`);
      }).join('')
    : '';
  const synologyPhotosHtml = kind === 'install' ? synologyPhotosBlock(synologyPhotos, 'install') : '';
  dialog(
    kind === 'import' ? 'Import an Immich library' : 'Create a new library',
    `<form data-form="review" data-kind="${kind}">${field('Library name', 'name', 'My library', 'text', 'required maxlength="120"')}${select('Release', 'tag', releases.map(r => [r.tag, r.tag]))}${kind === 'import' ? select('Source installation', 'sourceId', discovered.sources.map(s => [s.id, `${s.product || 'Immich'} · ${s.project || s.id.slice(0, 12)} · ${s.version}`])) : select('Media folder', 'mediaPath', mediaChoices, preselectedMediaPath || undefined)}${synologyPhotosHtml}${pathField('Database parent folder', 'databaseRoot', d.databaseStorage?.suggestedPath, 'required', dbSuggestion ? dbSuggestion.trim() : '')}${kind === 'install' ? pathField('Thumbnails folder (optional)', 'thumbnailsPath', '', 'placeholder="Leave blank to keep thumbnails with photos"', `Put thumbnails on a faster SSD volume if available.${thumbsSuggestion} If this drive fails, Frameleaf can make new thumbnails from your photos, but not developed versions, restorations and creator pictures kept with them.`) : ''}${field('Library web port', 'port', String(d.suggestedPort ?? 2283), 'number', 'required min="1024" max="65535"')}${select('Machine learning', 'ml', [['true', 'Enabled'], ['false', 'Disabled']], hasGpu(d.host?.acceleration) ? 'true' : 'false')}<p class="small muted">Processing: ${esc(processor(d.host?.acceleration))}</p>${sourceReviewHtml}${galleryPreview}${notice('Preserve original storage', 'Manager creates a fresh PostgreSQL 19 directory. Imported media stays in place. The review checks the source, release, disk paths, backup and service cutover before installation.')}<button class="btn primary" type="submit">Review installation</button></form>`,
  );
}

async function openPhotoAppsDialog() {
  const { sources } = await api('photo-app-sources');
  const d = state.dashboard;
  const rows = (sources || []).map(s => [
    `${esc(s.name)}${s.version ? ` <span class="muted">${esc(s.version)}</span>` : ''}`,
    esc(s.database || 'unknown'),
    s.importable ? badge('Ready to capture', 'ok') : badge((s.reason || 'not importable').replaceAll('_', ' '), 'warn'),
    s.importable ? button('Capture & review', `photo-app-capture:${s.container}`, true) : '',
  ]);
  dialog(
    'Import from another photo app (Beta)',
    `<p>Manager can import libraries from PhotoPrism, Photoview, PiGallery2, Lychee, Nextcloud, Piwigo, and LibrePhotos containers on this NAS, or from an Ente Photos CLI export folder.</p><div class="space-top">${rows.length ? table(['Photo app', 'Database', 'Status', 'Action'], rows) : '<p class="muted">No other supported photo app containers were detected on this NAS.</p>'}</div><hr class="space-top"><form class="space-top" data-form="photo-app-ente"><h3>Import from Ente Photos export folder</h3><p class="small muted">Run <code>ente photos export &lt;folder&gt;</code> and <code>ente photos file list --all --json &gt; &lt;folder&gt;/ente-files.json</code> into a folder inside your mounted media folder.</p>${pathField('Ente export folder', 'path', d.storageRoots?.[0] || '/volume1/photos', 'required')}<button class="btn primary" type="submit">Inspect Ente export</button></form>`,
    true,
  );
}

async function openPhotoAppInspectDialog(operationId) {
  const [inspection, releases] = await Promise.all([
    api('photo-app-inspect', { operationId }),
    api('releases'),
  ]);
  if (!releases.length) throw new Error('No eligible application release is available');
  state.photoAppInspect = { operationId, inspection };
  const d = state.dashboard;
  const ownerRows = (inspection.owners || []).map((owner, idx) => `<tr><td>${esc(owner.name || owner.sourceId)}</td><td>${esc(owner.assets)}</td><td><input type="email" name="owner_email_${idx}" value="${esc(owner.email || '')}" required placeholder="owner@example.com"></td><td>${owner.restrictions?.length ? `<label class="inline-check"><input type="checkbox" name="owner_ack_${idx}" required>Acknowledge: ${esc(owner.restrictions.join(', '))}</label>` : 'None'}</td></tr>`).join('');
  const lossRows = (inspection.losses || []).map((loss, idx) => `<label class="inline-check"><input type="checkbox" name="loss_${idx}" value="${esc(loss.code)}" required>Approve difference: <strong>${esc(loss.code.replaceAll('_', ' '))}</strong> (${esc(loss.count)} items)</label>`).join('');
  dialog(
    `Review ${inspection.source.kind} import`,
    `<form data-form="photo-app-prepare" data-operation="${esc(operationId)}"><div class="row">${inspection.tested ? badge(`Tested (${inspection.testedVersion})`, 'ok') : badge('Best-effort version', 'warn')}<span>${esc(inspection.summary.owners)} owners · ${esc(inspection.summary.assets)} assets · ${esc(inspection.summary.albums)} albums · ${esc(inspection.summary.files)} files</span></div><div class="space-top"><h3>Map owners to Frameleaf emails</h3><div class="table-wrap"><table><thead><tr><th>Source owner</th><th>Assets</th><th>Frameleaf email</th><th>Restrictions</th></tr></thead><tbody>${ownerRows}</tbody></table></div></div>${lossRows ? `<div class="space-top"><h3>Preservation differences</h3>${lossRows}</div>` : ''}<div class="space-top split">${field('Library name', 'name', 'My library', 'text', 'required maxlength="120"')}${select('Release', 'tag', releases.map(r => [r.tag, r.tag]))}${select('Media folder', 'mediaPath', (d.storageRoots || []).map(p => [p, p]))}${pathField('Database parent folder', 'databaseRoot', d.databaseStorage?.suggestedPath, 'required')}${field('Library web port', 'port', String(d.suggestedPort ?? 2283), 'number', 'required min="1024" max="65535"')}${select('Machine learning', 'ml', [['true', 'Enabled'], ['false', 'Disabled']], hasGpu(d.host?.acceleration) ? 'true' : 'false')}</div><div class="actions space-top"><button class="btn primary" type="submit">Prepare import review</button>${button('Cancel capture', `photo-app-cancel:${operationId}`, false, false, 'danger')}</div></form>`,
    true,
  );
}

function sourceSettings(id, result) {
  const attention = result.source?.unsupportedSettings || [];
  dialog(
    'Import settings',
    `<form data-form="source-settings" data-source="${esc(id)}">${attention.length ? notice('Needs attention', `Frameleaf can't use these settings as they are: ${attention.join(', ')}. Adjust or remove them before importing.`, true) : ''}${textarea('Server settings (JSON)', 'settings', JSON.stringify(result.settings ?? {}, null, 2))}<p class="small muted">Masked values stay unchanged unless you replace them. These edits apply only to this import.</p><div class="actions space-top"><button class="btn primary" type="submit">Save for this import</button>${button('Use Immich settings', `source-reset:${id}`)}</div></form>`,
  );
}

function reviewed(title, review, actionName, choices) {
  if (review.ready === false) {
    const problems = (review.checks || []).filter(c => c.status !== 'ok');
    const rows = problems.map(c => [esc(c.id), esc(c.status), esc((c.code || '').replaceAll('_', ' ') + (c.detail ? `: ${c.detail}` : ''))]);
    dialog(`${title} · Checks need attention`, `${notice('Pre-flight checks blocked continuation', 'Fix the items below before continuing. Nothing has been changed.', true)}<div class="space-top">${table(['Check', 'Status', 'Detail'], rows.length ? rows : [['server', 'problem', 'Check failed']])}</div>`);
    return;
  }
  state.pendingReview = {
    action: actionName,
    id: review.id,
    approvalToken: review.approvalToken || undefined,
    requiresBootstrap: !!review.commonImport?.requiresBootstrap,
  };
  const details = {
    release: review.tag || review.to || review.release,
    expires: review.expires,
    choices,
    port: review.port,
    ml: review.ml,
    databaseStorage: review.databaseStorage,
    source: review.source,
    commonImport: review.commonImport,
    mounts: review.mounts,
    backup: review.backup,
    downtime: review.downtime,
    recovery: review.recovery,
    mediaIncluded: review.mediaIncluded,
    replacesInstallation: review.replacesInstallation,
  };
  const bootstrapHtml = review.commonImport?.requiresBootstrap
    ? `<div class="space-top"><h3>Initial Frameleaf administrator</h3><p class="small muted">Create the first administrator account for this imported library.</p>${field('Administrator name', 'bootstrapName', state.dashboard?.administrator?.name || '', 'text', 'required maxlength="200"')}${field('Administrator email', 'bootstrapEmail', '', 'email', 'required maxlength="254"')}${field('Administrator password', 'bootstrapPassword', '', 'password', 'required minlength="8" maxlength="72" autocomplete="new-password"')}</div>`
    : '';
  dialog(
    title,
    `<pre class="review-json">${esc(JSON.stringify(details, null, 2))}</pre>${notice('Recovery scope', 'A database checkpoint excludes original media. Preserve the existing media and original database. Read the review before continuing.')}${bootstrapHtml}<label class="row small-top"><input id="review-confirm" type="checkbox">I have reviewed storage, downtime and recovery.</label><div class="actions space-top">${button('Confirm and continue', `apply:${actionName}:${review.id}`, true, true)}</div>`,
    !!review.commonImport,
  );
  state.requestKey = crypto.randomUUID();
}

// ---------------------------------------------------------------------------
// Server Backup Interactive Dialogs
// ---------------------------------------------------------------------------
function openSbSettingsDialog() {
  const cfg = currentSbSettings(state.serverBackup);
  dialog(
    'Server Backup settings',
    `<form data-form="sb-settings"><div class="split">${field('Daily start time (24h HH:MM)', 'time', cfg.schedule.time, 'time', 'required')}${field('Optional stop window (HH:MM)', 'stop', cfg.schedule.stop || '', 'time', '', 'Leave blank to let scheduled backups run to completion.')}</div><div class="split">${field('Upload speed limit (Mbps)', 'limitMbps', cfg.limitMbps ?? '', 'number', 'min="0.5" max="10000" step="0.5" placeholder="Unlimited"')}${field('Keep latest snapshots', 'keepLast', cfg.retention.keepLast, 'number', 'required min="1" max="100"')}</div><div class="split">${field('Keep daily snapshots (days)', 'keepDays', cfg.retention.keepDays, 'number', 'required min="0" max="3650"')}${field('Keep monthly snapshots (months)', 'keepMonthly', cfg.retention.keepMonthly, 'number', 'required min="0" max="120"')}</div>${textarea('Exclusions (one pattern per line)', 'exclusions', cfg.exclusions.join('\n'), 'placeholder="*.tmp\ncache/"', 6)}<div class="actions">${button('Add Synology defaults', 'sb-add-synology-exclusions')}<span class="small muted">Skips Synology @eaDir/, #recycle/, #snapshot/, and metadata streams.</span></div><div class="actions space-top"><button class="btn primary" type="submit">Save settings</button></div></form>`,
    true,
  );
}
function showRecoveryKeyDialog(code, firstTime = false) {
  dialog(
    'Server Backup recovery key',
    `${notice('Store this key offline', 'Anyone with this recovery key can decrypt your backups, and without it your encrypted backups cannot be recovered.', true)}<div class="key-box">${esc(code)}</div><div class="actions"><button type="button" class="btn" data-copy-text="${esc(code)}">Copy key</button><button type="button" class="btn" data-download-key="${esc(code)}">Download .txt</button>${firstTime ? button('I have saved my recovery key', 'sb-key-saved', true) : ''}</div>`,
  );
}
async function renderSnapshotBrowserDialog(snapshot, pathSegments = []) {
  const result = await api('server-backup-browse', { snapshot, path: pathSegments });
  state.sbSnapshotBrowser = { snapshot, path: result.path, entries: result.entries };
  const breadcrumb = '/' + result.path.join('/');
  const upBtn = result.path.length ? `<button type="button" class="btn" data-sb-browse-up="1">Up</button>` : '';
  const rows = result.entries.length
    ? result.entries.map((entry, i) => `<div class="browser-row"><input type="checkbox" name="item" value="${i}">${entry.type === 'folder' ? `<button type="button" class="link-btn" data-sb-browse-into="${esc(entry.name)}">📁 ${esc(entry.name)}</button>` : `<span class="grow">📄 ${esc(entry.name)}</span>`}<span class="meta">${entry.type === 'file' ? esc(fmtSize(entry.bytes)) : 'Folder'}</span></div>`).join('')
    : '<div class="browser-row muted">This folder is empty in the snapshot.</div>';
  dialog(
    `Browse snapshot · ${snapshot}`,
    `<div class="crumb">${esc(breadcrumb)}</div><div class="actions">${upBtn}</div><form data-form="sb-restore-items"><div class="browser-list">${rows}</div><label class="inline-check"><input type="checkbox" id="sb-restore-custom" name="useCustomInto">Restore into a different folder instead of original locations</label><div id="sb-restore-into-wrap" hidden>${pathField('Restore destination folder', 'into', defaultBrowseStart(), '')}</div><div class="actions space-top"><button class="btn primary" type="submit">Restore selected</button></div></form>`,
    true,
  );
}
async function openSnapshotContentsDialog(snapshot) {
  const { folders } = await api('server-backup-contents', { snapshot });
  if (!folders || !folders.length) {
    toast('This snapshot does not carry a folder inventory; opening file browser.');
    await renderSnapshotBrowserDialog(snapshot, []);
    return;
  }
  state.sbSnapshotBrowser = { snapshot, contents: folders };
  const rows = folders.map((f, idx) => `<tr><td><input type="checkbox" name="folder" value="${idx}" ${f.reachable ? 'checked' : 'disabled data-unreachable="1"'}></td><td class="mono">${esc(f.path)}</td><td>${f.kind === 'manager' ? badge(roleLabel(f.role), 'muted') : badge('Folder', 'ok')}</td><td>${esc(`${f.files} files · ${fmtSize(f.bytes)}`)}</td><td>${f.reachable ? badge('Reachable', 'ok') : badge('Restore into custom folder', 'warn')}</td></tr>`).join('');
  dialog(
    `Restore folders · ${snapshot}`,
    `<form data-form="sb-restore-contents"><p class="small muted">Choose folders from this snapshot to restore back to their original paths or into another folder.</p><div class="table-wrap small-top"><table><thead><tr><th></th><th>Folder</th><th>Type</th><th>Size</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div><label class="inline-check"><input type="checkbox" id="sb-restore-custom" name="useCustomInto">Restore into a different folder</label><div id="sb-restore-into-wrap" hidden>${pathField('Restore destination folder', 'into', defaultBrowseStart(), '')}</div><div class="actions space-top"><button class="btn primary" type="submit">Start restore</button></div></form>`,
    true,
  );
}
async function openTakeoverDialog() {
  const { machines } = await api('server-backup-cloud-machines', {}).catch(() => ({ machines: [] }));
  const listHtml = machines.length
    ? table(['Previous server', 'Last backup', 'Action'], machines.map(m => [esc(m.name), esc(m.lastBackupAt ? date(m.lastBackupAt) : 'Never'), button('Request takeover', `sb-takeover-ask:${m.instanceId}`, true)]))
    : '<p class="muted">No other backup servers are linked to this Frameleaf Cloud account.</p>';
  dialog(
    'Replace a previous server',
    `<p>If this NAS is replacing an earlier server on your Frameleaf Cloud account, request a takeover here, approve it on Frameleaf Cloud, and then unlock its backups with its recovery key or Cloud key copy.</p><div class="space-top">${listHtml}</div><div class="actions space-top">${button('Enter recovery key', 'sb-adopt-key-open')}${button('Unlock Cloud key copy', 'sb-adopt-key-copy-open')}</div>`,
    true,
  );
}

// ---------------------------------------------------------------------------
// External Folders Manager
// ---------------------------------------------------------------------------
async function openExternalFoldersDialog() {
  const [{ services }, synologyPhotos] = await Promise.all([
    api('container-settings'),
    discoverSynologyPhotos(state.dashboard?.storageRoots || []),
  ]);
  const mounts = (services?.['frameleaf-server']?.mounts || []);
  const rows = mounts.map((m, idx) => [
    `<span class="mono">${esc(m.source)}</span>`,
    `<span class="mono">${esc(m.target)}</span>`,
    m.readOnly ? badge('Read-only', 'ok') : badge('Read/Write', 'warn'),
    button('Remove', `ext-folder-remove:${idx}`, false, false, 'danger'),
  ]);
  dialog(
    'External photo folders',
    `<p class="small muted">Mount additional shared folders from your Synology NAS into <code>frameleaf-server</code> (usually read-only under <code>/external/…</code>). Saving restarts the library services with the updated mounts.</p><div class="space-top">${rows.length ? table(['Host folder', 'Container path', 'Access', 'Action'], rows) : '<p class="muted">No external folders configured.</p>'}</div>${synologyPhotosBlock(synologyPhotos, 'external')}<form class="space-top" data-form="ext-folder-add"><h3>Add external folder</h3>${pathField('Host folder on NAS', 'source', defaultBrowseStart(), 'required placeholder="/volume1/family-archive"')}${field('Mount path inside server', 'target', '/external/photos', 'text', 'required placeholder="/external/archive"')}<label class="inline-check"><input type="checkbox" name="readOnly" checked>Mount read-only (recommended)</label><button class="btn primary" type="submit">Add & apply</button></form>`,
    true,
  );
  state.requestKey = crypto.randomUUID();
}

// ---------------------------------------------------------------------------
// Thumbnail Move Review (Copy vs Start Fresh, FL-2152 / FL-2191)
// ---------------------------------------------------------------------------
async function openThumbMoveReview(root, exact, fresh, from = '') {
  const payload = { root, ...(exact ? { exact: true } : {}), ...(fresh ? { fresh: true } : {}) };
  const review = await api('review-thumbnail-move', payload);
  state.thumbMove = { root, exact: !!exact, fresh: !!fresh, from, review };
  state.pendingReview = { action: 'move-thumbnails', id: review.id };
  state.requestKey = crypto.randomUUID();

  let measured = '';
  if (review.fresh) {
    const copied = review.files ? `${Number(review.files).toLocaleString()} ${review.files === 1 ? 'file' : 'files'} · ${fmtSize(review.bytes)} to copy` : 'Nothing to copy';
    measured = review.assets == null ? copied : `${copied} · ${Number(review.assets).toLocaleString()} thumbnails to make again`;
  } else if (review.same) {
    measured = `${Number(review.files || 0).toLocaleString()} files already here · nothing to copy`;
  } else {
    measured = `${Number(review.files || 0).toLocaleString()} files · ${fmtSize(review.bytes)} to copy`;
  }

  const notes = review.fresh
    ? [
        'Frameleaf is unavailable while Manager copies and checks the files it can’t make again, such as versions developed in another app, restorations and creator pictures. Nothing is switched until every one is checked.',
        'Frameleaf then makes new thumbnails from your photos in the background. Until each one is made, its photo shows a placeholder. On a large library this can take many hours.',
        'Your current thumbnails folder is kept as it is. Keep it until the new thumbnails are made and you have checked that your photos look right.',
      ]
    : review.same
      ? [
          'Frameleaf restarts, which takes about a minute. Nothing is copied: these are the thumbnails you already have, reached at this folder.',
          'If thumbnails are ever missing from this folder, Frameleaf can make them again from your photos.',
        ]
      : [
          'Frameleaf is unavailable until the copy finishes. Uploads and background work pause first.',
          'Manager checks every copy before switching. If that drive ever fails, Frameleaf can make new thumbnails from your photos, but not the other files kept with them: versions developed in another app, restorations and creator pictures. Include this folder in your backups.',
        ];

  const modeChoices = !review.same
    ? `<div class="choice-grid" role="radiogroup" aria-label="How to move thumbnails">
        <label class="choice-card ${!review.fresh ? 'checked' : ''}"><input type="radio" name="thumb-move-mode" value="copy" ${!review.fresh ? 'checked' : ''}><div><strong>Copy thumbnails</strong><small>Every thumbnail is ready as soon as Frameleaf starts.</small></div></label>
        <label class="choice-card ${review.fresh ? 'checked' : ''}"><input type="radio" name="thumb-move-mode" value="fresh" ${review.fresh ? 'checked' : ''}><div><strong>Start fresh</strong><small>Frameleaf makes new thumbnails from your photos. Only files it can’t make again are copied.</small></div></label>
      </div>`
    : '';

  const warnings = [
    review.missingFiles
      ? notice('Files on another drive', `${Number(review.missingFiles).toLocaleString()} of the files in your thumbnails folder aren’t in this one: they are on another drive. Frameleaf can make missing thumbnails again, but not versions developed in another app, restorations or creator pictures.`, true)
      : '',
    review.networkShare
      ? notice('Network share', 'This is a network share. Thumbnails load more slowly from one, and Frameleaf can’t start while it is offline.', true)
      : '',
  ].join('');

  dialog(
    'Review thumbnail move',
    `<dl class="kv">${from ? `<dt>Current folder</dt><dd class="mono">${esc(from)}</dd>` : ''}<dt>New folder</dt><dd class="mono">${esc(root)}</dd><dt>Measured</dt><dd><strong>${esc(measured)}</strong></dd></dl>${modeChoices}${warnings}<div class="small-top">${notes.map(n => `<p class="small muted">${esc(n)}</p>`).join('')}</div><label class="row small-top"><input id="review-confirm" type="checkbox">I have reviewed storage, downtime and recovery.</label><div class="actions space-top">${button(review.fresh ? 'Start fresh' : 'Confirm and continue', `apply:move-thumbnails:${review.id}`, true, true)}</div>`,
    true,
  );
}

// ---------------------------------------------------------------------------
// Rollback Confirmation Sheet (FL-973)
// ---------------------------------------------------------------------------
async function openRollbackSheet() {
  const review = await api('review-rollback', {});
  state.rollbackReview = review;
  state.requestKey = crypto.randomUUID();
  const targetVer = String(review.to || review.previous || '').replace(/^frameleaf-v?/, '');
  const at = review.updatedAt ? date(review.updatedAt) : 'before the update';
  const since = review.since;
  const lost = [];
  if (!since) {
    lost.push('Anything added or changed in Frameleaf since the update');
  } else {
    if (since.uploads) lost.push(`${Number(since.uploads).toLocaleString()} ${since.uploads === 1 ? 'photo or video' : 'photos and videos'} uploaded since the update: files stay on disk, and Library care can re-add them`);
    if (since.libraryFiles) lost.push(`${Number(since.libraryFiles).toLocaleString()} ${since.libraryFiles === 1 ? 'file' : 'files'} from your folders: re-added at the next folder scan`);
    if (since.albums || since.names) {
      const made = [since.albums && `${since.albums} album(s) made`, since.names && `${since.names} face name(s) given`].filter(Boolean);
      lost.push(`${made.join(' and ')} since the update`);
    }
    if (!lost.length) lost.push('Nothing was added since the update');
  }
  dialog(
    `Go back to Frameleaf ${targetVer || 'previous release'}?`,
    `<h3>What goes back</h3><ul class="rollback-list"><li>Frameleaf ${esc(targetVer || review.to || '')}, as it was before the update</li><li>Your settings and database as they were at ${esc(at)}</li></ul><h3 class="small-top">What stays</h3><ul class="rollback-list"><li>Every photo and video file, including new ones</li><li>Your drives and folders</li></ul><h3 class="small-top">Done since the update, which will be undone</h3><ul class="rollback-list">${lost.map(line => `<li>${esc(line)}</li>`).join('')}</ul><p class="small muted small-top">Frameleaf is closed for about 5 minutes while this happens.</p><div class="field small-top"><label for="rollback-confirm-input">Type <strong>go back</strong> to confirm</label><input id="rollback-confirm-input" type="text" autocomplete="off" spellcheck="false" placeholder="go back"></div><div class="actions space-top">${button(`Go back to ${targetVer || 'previous release'}`, `apply-rollback:${review.id}`, true, true)}</div>`,
    true,
  );
}

// ---------------------------------------------------------------------------
// Structured Container Settings Dialog (FL-1476 / FL-2131 / Manager 1.3.24)
// ---------------------------------------------------------------------------
async function openContainerSettingsDialog(initialTab = 'frameleaf-server') {
  const { services, stack, outside } = await api('container-settings');
  const read = map => Object.fromEntries(H.CONTAINERS.map(c => [c.id, H.fromApi(map?.[c.id])]));
  state.containerEditor = {
    tab: initialTab,
    saved: read(services),
    draft: read(services),
    outside: Object.fromEntries(Object.entries(outside || {}).map(([id, o]) => [id, H.fromApi(o)])),
    stack: stack || null,
    rawMode: false,
    rawText: JSON.stringify(services ?? {}, null, 2),
    query: '',
    customName: '',
    customValue: '',
  };
  state.requestKey = crypto.randomUUID();
  renderContainerSettingsDialog();
}

function csSerializeDraft(ed) {
  const result = {};
  for (const c of H.CONTAINERS) {
    const out = H.toApi(ed.draft[c.id]);
    if (Object.keys(out).length) result[c.id] = out;
  }
  return result;
}
function csIsDirty(ed) {
  return JSON.stringify(csSerializeDraft({ draft: ed.draft })) !== JSON.stringify(csSerializeDraft({ draft: ed.saved }));
}
function csHasInvalid(ed) {
  return H.CONTAINERS.some(c => {
    const cur = ed.draft[c.id];
    const envBad = cur.environment.some(([name, value]) => H.valueIssue(name, value, cur.environment) || ['invalid', 'reserved'].includes(H.nameStatus(name, c.id).status));
    const mountBad = cur.mounts.some((m, i) => H.mountIssue(m, cur.mounts.filter((_, j) => j !== i)));
    return envBad || mountBad;
  });
}

function renderContainerSettingsDialog() {
  const ed = state.containerEditor;
  if (!ed) return;
  const tab = ed.tab;
  const cur = ed.draft[tab];
  const host = H.hostOf(state.dashboard?.host);
  const outsideDraft = ed.outside[tab];
  const hasOutside = outsideDraft && (outsideDraft.environment.length || outsideDraft.mounts.length);
  const dirty = csIsDirty(ed);
  const invalid = !ed.rawMode && csHasInvalid(ed);

  const tabsHtml = `<div class="tab-bar" role="tablist">${H.CONTAINERS.map(c => `<button type="button" class="tab-btn ${tab === c.id ? 'active' : ''}" role="tab" aria-selected="${tab === c.id}" data-cs-tab="${esc(c.id)}">${esc(c.label)}</button>`).join('')}<div class="grow"></div><button type="button" class="btn" data-cs-toggle-raw="1">${ed.rawMode ? 'Guided editor' : 'Raw JSON'}</button></div>`;

  let bodyHtml = tabsHtml;
  if (hasOutside) {
    bodyHtml += `<div class="notice warning"><div class="grow"><strong>Changed outside Manager</strong><p>This container has settings modified directly in Docker/Container Manager. Adopt them into Manager so future updates keep them.</p><div class="actions small-top"><button type="button" class="btn" data-cs-adopt-outside="1">Adopt into draft</button></div></div></div>`;
  }

  if (ed.rawMode) {
    bodyHtml += `<form data-form="containers"><p class="small muted">Edit raw JSON overrides per service: <code>frameleaf-server</code>, <code>frameleaf-machine-learning</code>, and <code>database</code>.</p>${textarea('Settings (JSON)', 'services', ed.rawText)}<div class="actions space-top"><button class="btn primary" type="submit">Apply settings</button>${button('External folders', 'external-folders')}</div></form>`;
  } else {
    // Hardware suggestions
    const valueNow = name => cur.environment.find(([n]) => n === name)?.[1];
    const suggestions = H.suggestionsFor(host, tab).filter(s => valueNow(s.name) !== s.value);
    if (suggestions.length) {
      bodyHtml += `<div class="notice"><div class="grow"><strong>Suggestions for this server</strong>${suggestions.map(s => `<div class="row small-top"><span class="grow"><code>${esc(s.name)}</code> = <strong>${esc(s.shown)}</strong> — ${esc(s.reason)}</span><button type="button" class="btn" data-cs-apply-suggestion="${esc(s.name)}" data-cs-value="${esc(s.value)}">Apply</button></div>`).join('')}</div></div>`;
    }

    // Current environment rows
    const envRows = cur.environment.map(([name, value], i) => {
      const status = H.nameStatus(name, tab);
      const entry = status.entry;
      const issue = H.valueIssue(name, value, cur.environment);
      let control = '';
      if (entry?.type === 'switch') {
        control = `<select data-cs-env="${i}"><option value="true" ${value === 'true' ? 'selected' : ''}>On (true)</option><option value="false" ${value !== 'true' ? 'selected' : ''}>Off (false)</option></select>`;
      } else if (entry?.type === 'choice') {
        const opts = entry.options.includes(value) ? entry.options : [...entry.options, value];
        control = `<select data-cs-env="${i}">${opts.map(o => `<option value="${esc(o)}" ${o === value ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
      } else if (entry?.type === 'number' && entry.unit) {
        const shownVal = /^\d+(\.\d+)?$/.test(value) ? String(Number(value) / entry.unit) : value;
        control = `<div class="row"><input type="text" data-cs-env="${i}" data-cs-unit="${entry.unit}" value="${esc(shownVal)}" style="width:110px"><span class="small muted">${esc(entry.suffix || '')}</span></div>`;
      } else {
        control = `<input type="text" data-cs-env="${i}" value="${esc(value)}" placeholder="${esc(entry?.placeholder || '')}">`;
      }
      const note = issue ? `<span class="field-err">${esc(issue)}</span>` : (status.status !== 'known' && status.message ? `<small>${esc(status.message)}</small>` : (entry?.about ? `<small>${esc(entry.about)}</small>` : ''));
      return [
        `<strong>${esc(entry?.label || name)}</strong><small class="mono">${esc(name)}</small>`,
        `${control}${note}`,
        `<button type="button" class="btn danger" data-cs-env-remove="${i}">Remove</button>`,
      ];
    });
    bodyHtml += `<h3>Environment settings</h3><div class="small-top">${envRows.length ? table(['Setting', 'Value', ''], envRows) : '<p class="small muted">No custom environment settings for this service yet.</p>'}</div>`;

    // Add setting search + catalog + ON_ANOTHER_PAGE
    const q = ed.query.trim().toLowerCase();
    const existingNames = new Set(cur.environment.map(([n]) => n));
    const offered = H.CATALOG.filter(e => e.in.includes(tab) && !existingNames.has(e.name) && (!q || `${e.label} ${e.name} ${e.about} ${H.GROUPS[e.group] || ''}`.toLowerCase().includes(q)));
    const elsewhere = H.ON_ANOTHER_PAGE.filter(e => e.in === tab && (!q || `${e.label} ${e.names.join(' ')} ${e.about}`.toLowerCase().includes(q)));
    const catalogItems = offered.slice(0, 14).map(e => `<button type="button" class="catalog-item" data-cs-add-known="${esc(e.name)}"><span><strong>${esc(e.label)}</strong> <code class="mono">${esc(e.name)}</code><small>${esc(e.about || `Default: ${e.default}`)}</small></span><span class="badge muted">${esc(H.GROUPS[e.group] || e.group)}</span></button>`).join('');
    const elsewhereItems = elsewhere.map(e => `<button type="button" class="catalog-item" data-cs-leave="${esc(e.page)}"><span><strong>${esc(e.label)}</strong> <code class="mono">${esc(e.names[0])}</code><small>${esc(e.about)}</small></span><span class="badge">${esc(e.page)}</span></button>`).join('');

    const customStatus = ed.customName ? H.nameStatus(ed.customName.trim(), tab) : null;
    const customBlocked = !ed.customName.trim() || ['invalid', 'reserved', 'elsewhere'].includes(customStatus?.status) || existingNames.has(ed.customName.trim());
    const customHint = customStatus && customStatus.status !== 'known'
      ? `<div class="row small-top"><span class="small muted grow">${esc(existingNames.has(ed.customName.trim()) ? `${ed.customName.trim()} is already set.` : customStatus.message)}</span>${(customStatus.entry || customStatus.suggestion) && customStatus.status !== 'elsewhere' ? `<button type="button" class="btn" data-cs-use-name="${esc((customStatus.entry || customStatus.suggestion).name)}">Use ${esc((customStatus.entry || customStatus.suggestion).name)}</button>` : ''}${customStatus.page ? `<button type="button" class="btn" data-cs-leave="${esc(customStatus.page)}">Open ${esc(customStatus.page)}</button>` : ''}</div>`
      : '';

    bodyHtml += `<details class="small-top" ${ed.query || ed.customName ? 'open' : ''}><summary class="small blue">Add a setting</summary><div class="small-top"><input type="text" id="cs-search" placeholder="Search settings (e.g. FRAMELEAF_LOCAL_URL, UPLOAD_LOCATION, iCloud)…" value="${esc(ed.query)}"></div><div class="catalog-list">${catalogItems}${elsewhereItems ? `<div class="browser-row muted"><strong>On another page</strong></div>${elsewhereItems}` : ''}${!catalogItems && !elsewhereItems ? `<div class="browser-row muted">No listed setting matches “${esc(ed.query)}”. You can add a custom variable below.</div>` : ''}</div><div class="split small-top"><input type="text" id="cs-custom-name" placeholder="CUSTOM_VARIABLE" value="${esc(ed.customName)}"><div class="input-row"><input type="text" id="cs-custom-value" placeholder="Value" value="${esc(ed.customValue)}"><button type="button" class="btn" data-cs-add-custom="1" ${customBlocked ? 'disabled' : ''}>Add</button></div></div>${customHint}</details>`;

    // Extra folders (mounts) with purpose
    const mountRows = cur.mounts.map((m, i) => {
      const mErr = H.mountIssue(m, cur.mounts.filter((_, j) => j !== i));
      const purposeSelect = tab === 'frameleaf-server'
        ? `<select data-cs-mount-purpose="${i}">${Object.entries(H.PURPOSES).map(([k, label]) => `<option value="${esc(k)}" ${m.purpose === k ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select>`
        : esc(H.PURPOSES[m.purpose] || 'Folder');
      return [
        `<span class="mono">${esc(m.source)}</span>${mErr ? `<span class="field-err">${esc(mErr)}</span>` : ''}`,
        `<span class="mono">${esc(m.target)}</span>`,
        purposeSelect,
        `<label class="row"><input type="checkbox" data-cs-mount-ro="${i}" ${m.readOnly ? 'checked' : ''}>RO</label>`,
        `<button type="button" class="btn danger" data-cs-mount-remove="${i}">Remove</button>`,
      ];
    });
    bodyHtml += `<h3 class="space-top">Extra folders</h3><div class="small-top">${mountRows.length ? table(['Host folder', 'Container path', 'Purpose', 'Access', ''], mountRows) : '<p class="small muted">No extra folders configured for this service.</p>'}</div>`;

    // Resource limits
    bodyHtml += `<div class="split space-top">${field('Memory limit (e.g. 4g, 2048m)', 'cs_memory', cur.memory, 'text', 'data-cs-memory="1" placeholder="No limit"')}${field('CPU limit (e.g. 2)', 'cs_cpus', cur.cpus, 'number', 'data-cs-cpus="1" min="0.5" max="64" step="0.5" placeholder="No limit"')}</div>`;

    // Managed settings
    const managed = H.managerView(ed.stack?.[tab], ed.saved[tab], tab);
    if (managed.length) {
      bodyHtml += `<details class="small-top"><summary class="small muted">Managed by Manager (${managed.length})</summary><div class="small-top">${table(['Variable', 'Value', 'Note'], managed.map(m => [
        `<span class="mono">${esc(m.name)}</span>`,
        `<span class="mono">${esc(m.value)}</span>`,
        `${esc(m.why)}${m.change?.page ? ` <button type="button" class="btn" data-cs-leave="${esc(m.change.page)}">Open ${esc(m.change.page)}</button>` : ''}${m.change?.override ? ` <button type="button" class="btn" data-cs-add-known="${esc(m.change.override)}">Override</button>` : ''}`,
      ]))}</div></details>`;
    }

    bodyHtml += `<div class="actions space-top"><button type="button" class="btn primary" data-cs-save="1" ${invalid || !dirty ? 'disabled' : ''}>Apply settings</button>${button('External folders', 'external-folders')}</div>`;
  }

  if (ed.stack) {
    bodyHtml += `<details class="small-top"><summary class="small muted">View rendered Compose stack</summary><pre class="review-json small-top">${esc(typeof ed.stack === 'string' ? ed.stack : JSON.stringify(ed.stack, null, 2))}</pre></details>`;
  }

  dialog('Container settings', bodyHtml, true);
}

// ---------------------------------------------------------------------------
// Action Dispatcher
// ---------------------------------------------------------------------------
async function saveSbSettings(nextSettings) {
  state.serverBackup = await api('server-backup-settings', nextSettings);
}

async function action(value) {
  if (value === 'close-dialog') { state.containerEditor = null; state.thumbMove = null; state.rollbackReview = null; $('#dialog').close(); return; }
  if (value.startsWith('page:')) { state.page = value.slice(5); await render(); return; }
  if (value === 'refresh') { await refresh(); return; }
  if (value === 'open-library') {
    if (!state.dashboard?.appUrl) throw new Error('Library address is unavailable');
    const url = new URL(state.dashboard.appUrl);
    if (!['http:', 'https:'].includes(url.protocol) || url.hostname !== location.hostname || url.username || url.password) throw new Error('Invalid library address');
    window.open(url.href, '_blank', 'noopener,noreferrer'); return;
  }
  if (value === 'logout') {
    await api('logout', {});
    resetSessionState();
    await boot(); return;
  }
  if (value.startsWith('setup:')) {
    const rest = value.slice(6), colon = rest.indexOf(':');
    await setup(colon === -1 ? rest : rest.slice(0, colon), colon === -1 ? '' : rest.slice(colon + 1)); return;
  }
  if (value === 'photo-apps') { await openPhotoAppsDialog(); return; }
  if (value.startsWith('photo-app-capture:')) {
    const { id } = await api('photo-app-capture', { container: value.slice(18), key: crypto.randomUUID() });
    $('#dialog').close(); toast(`Capture started (${id.slice(0, 8)}). Waiting for review…`);
    state.page = 'Activity'; await refresh(); return;
  }
  if (value.startsWith('photo-app-inspect:')) { await openPhotoAppInspectDialog(value.slice(18)); return; }
  if (value.startsWith('photo-app-cancel:')) {
    await api('photo-app-cancel', { operationId: value.slice(17) });
    if ($('#dialog').open) $('#dialog').close();
    toast('Photo app capture cancelled.'); await refresh(); return;
  }
  if (value.startsWith('control:')) {
    const control = value.slice(8);
    dialog(`${control[0].toUpperCase()}${control.slice(1)} library services?`, `<p>${control === 'backup' ? 'Create an encrypted database-only checkpoint.' : 'This changes the managed library services. Manager stays available.'}</p><div class="space-top">${button('Confirm', `run-control:${control}`, true)}</div>`);
    state.requestKey = crypto.randomUUID(); return;
  }
  if (value.startsWith('run-control:')) { await api('control', { action: value.slice(12), key: state.requestKey }); $('#dialog').close(); await refresh(); return; }
  if (value === 'diagnostics') {
    const { checks } = await api('diagnostics', {});
    const managerTable = table(
      ['Check', 'Status', 'Detail'],
      (checks || []).map(c => [esc(c.name), c.ok === true ? badge('OK', 'ok') : c.ok === false ? badge('Problem', 'err') : badge('Note', 'muted'), esc(c.detail)]),
    );
    const httpsOk = location.protocol === 'https:';
    const libraryPort = currentLibraryPort();
    const configuredExclusions = Array.isArray(state.serverBackup?.settings?.exclusions)
      ? state.serverBackup.settings.exclusions
      : DEFAULT_SB_SETTINGS.exclusions;
    const missingExclusions = ['@eaDir/', '#recycle/', '#snapshot/'].filter(item => !configuredExclusions.includes(item));
    const synoRows = [
      ['DSM HTTPS origin', httpsOk ? badge('OK', 'ok') : badge('Attention', 'warn'), esc(httpsOk ? location.origin : `Open DSM over HTTPS (currently ${location.origin})`)],
      ['Library port & DSM Firewall', badge('Note', 'muted'), esc(`Library port ${libraryPort} — allow Frameleaf Photo Library in Control Panel → Security → Firewall.`)],
      [
        'Server Backup Synology exclusions',
        missingExclusions.length ? badge('Attention', 'warn') : badge('OK', 'ok'),
        esc(missingExclusions.length ? `Missing: ${missingExclusions.join(', ')} — use "Add Synology defaults" in Server backup settings` : '@eaDir/, #recycle/, #snapshot/ excluded'),
      ],
      ['Reverse proxy & WebSockets', badge('Note', 'muted'), esc('For HTTPS external access, configure Control Panel → Login Portal → Advanced → Reverse Proxy with Create → WebSocket headers.')],
    ];
    dialog('Connection checks', `${managerTable}<h3 class="space-top">Synology environment</h3><div class="small-top">${table(['Check', 'Status', 'Detail'], synoRows)}</div>`, true); return;
  }
  if (value === 'diagnostics-report') {
    const blob = await api('diagnostics-report', {}, true);
    downloadBlob(blob, `frameleaf-troubleshooting-${new Date().toISOString().slice(0, 10)}.txt`);
    toast('Troubleshooting report downloaded.'); return;
  }
  if (value.startsWith('auto-update:')) { await api('auto-update', { enabled: value.slice(12) === 'true' }); await refresh(); toast('Automatic update preference saved.'); return; }
  if (value === 'review-rollback') { await openRollbackSheet(); return; }
  if (value.startsWith('apply-rollback:')) {
    const typed = ($('#rollback-confirm-input')?.value || '').trim().toLowerCase();
    if (typed !== 'go back') throw new Error('Type "go back" to confirm rollback');
    await api('rollback', { id: value.slice(15), key: state.requestKey });
    state.rollbackReview = null;
    $('#dialog').close(); state.page = 'Activity'; await refresh(); return;
  }
  if (value.startsWith('logs:')) { const logs = await api('logs', { id: value.slice(5) }); dialog('Service log', `<pre class="log">${esc(logs.logs)}</pre>`, true); return; }
  if (value.startsWith('resume:')) { await api('resume', { id: value.slice(7) }); await refresh(); return; }
  if (value.startsWith('resume-bootstrap:')) {
    const opId = value.slice(17);
    dialog('Re-enter administrator credentials', `<form data-form="resume-bootstrap" data-operation="${esc(opId)}"><p class="small muted">Enter the initial administrator details to resume this import.</p>${field('Administrator name', 'name', state.dashboard?.administrator?.name || '', 'text', 'required maxlength="200"')}${field('Administrator email', 'email', '', 'email', 'required maxlength="254"')}${field('Administrator password', 'password', '', 'password', 'required minlength="8" maxlength="72" autocomplete="new-password"')}<button class="btn primary" type="submit">Resume import</button></form>`);
    return;
  }
  if (value.startsWith('fresh-retry:')) {
    const opId = value.slice(12);
    const op = (state.dashboard?.operations || []).find(item => item.id === opId);
    if (!op?.thumbnailMove) throw new Error('Thumbnail move details are unavailable');
    if (op.state !== 'complete') await api('recover', { id: op.id });
    state.freshRetry = { root: op.thumbnailMove.root, exact: !!op.thumbnailMove.exact, from: op.thumbnailMove.from || '' };
    state.page = 'Storage';
    await refresh();
    return;
  }
  if (value.startsWith('cancel:')) { dialog('Review cancellation', `<p>Manager will determine whether cancellation is safe. Once replacement software may have written media, manual recovery can be required.</p><div class="space-top">${button('Request cancellation', `recover:${value.slice(7)}`, true)}</div>`); return; }
  if (value.startsWith('recover:')) { await api('recover', { id: value.slice(8) }); $('#dialog').close(); await refresh(); return; }
  if (value.startsWith('stop-move:')) { await api('stop-move', { id: value.slice(10) }); toast('Stop requested for library move.'); await refresh(); return; }

  // Database backups
  if (value === 'unlock') { dialog('Unlock database backups', `<form data-form="unlock">${field('Recovery key', 'key', '', 'password', 'required maxlength="128" autocomplete="off"')}<button class="btn primary" type="submit">Unlock</button></form>`); return; }
  if (value.startsWith('restore:')) {
    dialog('Review database restore', `<form data-form="restore-review" data-snapshot="${esc(value.slice(8))}">${pathField('Database parent folder', 'databaseRoot', state.dashboard.databaseStorage?.suggestedPath, 'required')}<label class="inline-check"><input type="checkbox" name="thumbnailFallback">Keep thumbnails in the photos folder if their separate drive is unavailable</label>${notice('Fresh database target', 'A restore allocates a new PostgreSQL directory, preserves earlier targets, and requires the original media locations.')}<button class="btn primary" type="submit">Review restore</button></form>`);
    return;
  }
  if (value.startsWith('backup-delete:')) {
    dialog('Delete recovery point', `<form data-form="backup-delete" data-id="${esc(value.slice(14))}">${notice('Permanent deletion', 'Deleting a database checkpoint cannot be undone. Enter your Manager password to confirm.', true)}${field('Manager password', 'password', '', 'password', 'required autocomplete="current-password"')}<button class="btn danger" type="submit">Delete checkpoint</button></form>`);
    return;
  }

  // Updates & review application
  if (value.startsWith('update:')) { reviewed('Review release update', await api('review-update', { tag: value.slice(7) }), 'update'); return; }
  if (value.startsWith('apply:')) {
    if (!$('#review-confirm')?.checked) throw new Error('Review confirmation is required');
    const rest = value.slice(6), colon = rest.indexOf(':');
    const operation = rest.slice(0, colon), id = rest.slice(colon + 1);
    const payload = { [operation === 'install' ? 'reviewId' : 'id']: id, key: state.requestKey };
    if (operation === 'install' && state.pendingReview?.approvalToken) payload.approvalToken = state.pendingReview.approvalToken;
    if (operation === 'install' && state.pendingReview?.requiresBootstrap) {
      const name = $('#bootstrapName')?.value?.trim(), email = $('#bootstrapEmail')?.value?.trim(), password = $('#bootstrapPassword')?.value ?? '';
      if (!name || !email || !password) throw new Error('Initial administrator name, email and password are required');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid administrator email address');
      const passBytes = new TextEncoder().encode(password).length;
      if (password.length < 8 || passBytes > 72 || password.includes('\0')) throw new Error('Administrator password must be 8 to 72 bytes');
      payload.bootstrap = { name, email, password };
    }
    await api(operation, payload);
    state.pendingReview = null;
    $('#dialog').close(); state.page = 'Activity'; await refresh(); return;
  }

  // Storage moves & retained databases
  if (value === 'storage-move-library') {
    dialog('Move photo library', `<form data-form="storage-move-library">${pathField('Destination folder', 'root', defaultBrowseStart(), 'required', 'Photos are copied safely; the original folder is retained until you remove it.')}<button class="btn primary" type="submit">Review move</button></form>`);
    return;
  }
  if (value === 'storage-move-thumbs') {
    dialog(
      'Move thumbnails folder',
      `<form data-form="storage-move-thumbs">${pathField('Destination folder', 'root', defaultBrowseStart(), 'required', 'Choose a folder on a faster SSD volume. Photos stay where they are.')}<label class="inline-check"><input type="checkbox" name="exact" checked>Put thumbnails directly inside this folder</label><div class="choice-grid" role="radiogroup" aria-label="How to move thumbnails"><label class="choice-card checked"><input type="radio" name="fresh" value="false" checked><div><strong>Copy thumbnails</strong><small>Every thumbnail is ready as soon as Frameleaf starts.</small></div></label><label class="choice-card"><input type="radio" name="fresh" value="true"><div><strong>Start fresh</strong><small>Frameleaf makes new thumbnails from your photos. Only files it can’t make again are copied.</small></div></label></div><button class="btn primary" type="submit">Review thumbnail move</button></form>`,
      true,
    );
    return;
  }
  if (value === 'storage-thumbs-home') { reviewed('Review thumbnails return', await api('review-thumbnails-home', {}), 'thumbnails-home'); return; }
  if (value === 'storage-move-db') {
    dialog('Move library database', `<form data-form="storage-move-db">${pathField('New database parent folder', 'databaseRoot', state.dashboard.databaseStorage?.suggestedPath, 'required', 'Manager copies PostgreSQL cleanly and keeps the previous folder retained until removed.')}<button class="btn primary" type="submit">Review database move</button></form>`);
    return;
  }
  if (value.startsWith('remove-retained-db:')) {
    const dbPath = value.slice(19);
    dialog('Remove retained database folder?', `<p>Permanently delete <code class="mono">${esc(dbPath)}</code>? Only remove an earlier database folder after verifying your current library works normally.</p><div class="actions space-top">${button('Remove folder', `confirm-remove-retained-db:${dbPath}`, false, false, 'danger')}</div>`);
    return;
  }
  if (value.startsWith('confirm-remove-retained-db:')) {
    await api('remove-retained-database', { path: value.slice(27) });
    $('#dialog').close(); toast('Retained database folder removed.'); await render(); return;
  }

  // Server Backup actions
  if (value === 'sb-cloud-link') { state.serverBackup = await api('server-backup-cloud-link', {}); await render(); return; }
  if (value === 'sb-cloud-check') {
    const res = await api('server-backup-cloud-check', {});
    state.serverBackup = res;
    toast(res.linking === 'linked' ? 'Connected to Frameleaf Cloud.' : res.linking === 'waiting' ? 'Still waiting for approval on Frameleaf Cloud.' : `Cloud link ${res.linking}.`);
    await render(); return;
  }
  if (value === 'sb-cloud-disconnect-confirm') {
    dialog('Disconnect Frameleaf Cloud?', '<p>Backups will stop on this NAS. Stored backups remain in Frameleaf Cloud under their retention hold and can be reconnected later with your recovery key.</p><div class="actions space-top">' + button('Disconnect', 'sb-cloud-disconnect', false, false, 'danger') + '</div>');
    return;
  }
  if (value === 'sb-cloud-disconnect') { await api('server-backup-cloud-disconnect', {}); $('#dialog').close(); toast('Disconnected from Frameleaf Cloud.'); await render(); return; }
  if (value === 'sb-delete-confirm') {
    dialog('Delete all Cloud backups', `<form data-form="sb-delete">${notice('30-day safety hold', 'Backups stop immediately and Cloud places your stored data in a 30-day read-only hold before permanent deletion. You can cancel during the hold.', true)}${field('Manager password', 'password', '', 'password', 'required autocomplete="current-password"')}<button class="btn danger" type="submit">Schedule Cloud deletion</button></form>`);
    return;
  }
  if (value === 'sb-keep') { await api('server-backup-keep', {}); toast('Cloud backup deletion cancelled.'); await render(); return; }
  if (value === 'sb-first-key') { const { code } = await api('server-backup-first-key', {}); showRecoveryKeyDialog(code, true); return; }
  if (value === 'sb-key-saved') { await api('server-backup-key-saved', {}); $('#dialog').close(); toast('Recovery key confirmed saved.'); await render(); return; }
  if (value === 'sb-view-key') {
    dialog('View Server Backup recovery key', `<form data-form="sb-view-key">${field('Manager password', 'password', '', 'password', 'required autocomplete="current-password"')}<button class="btn primary" type="submit">Show recovery key</button></form>`);
    return;
  }
  if (value === 'sb-key-copy-save') {
    dialog('Keep locked key copy in Frameleaf Cloud', `<form data-form="sb-key-copy-save"><p class="small muted">Your recovery key is encrypted locally with a passphrase you choose before uploading. Frameleaf Cloud cannot unlock it.</p>${field('Manager password', 'password', '', 'password', 'required autocomplete="current-password"')}${field('Escrow passphrase', 'passphrase', '', 'password', 'required minlength="12" maxlength="1024" autocomplete="new-password"')}<button class="btn primary" type="submit">Save locked copy</button></form>`);
    return;
  }
  if (value === 'sb-key-copy-remove') {
    dialog('Remove Cloud key copy', `<form data-form="sb-key-copy-remove"><p class="small muted">Make sure you still have your offline recovery key before removing the Cloud copy.</p>${field('Manager password', 'password', '', 'password', 'required autocomplete="current-password"')}<button class="btn danger" type="submit">Remove Cloud copy</button></form>`);
    return;
  }
  if (value === 'sb-adopt-key-open') {
    dialog('Enter recovery key from another server', `<form data-form="sb-adopt-key"><p class="small muted">Enter the <code>FLRK-…</code> recovery key (or 64-character hex key) from the server whose backups you want to open.</p>${field('Recovery key', 'key', '', 'text', 'required maxlength="200" autocomplete="off"')}<button class="btn primary" type="submit">Verify & use key</button></form>`);
    return;
  }
  if (value === 'sb-adopt-key-copy-open') {
    dialog('Unlock Cloud key copy', `<form data-form="sb-adopt-key-copy"><p class="small muted">Enter the passphrase that locks the previous server’s Cloud key copy.</p>${field('Escrow passphrase', 'passphrase', '', 'password', 'required maxlength="1024" autocomplete="off"')}<button class="btn primary" type="submit">Unlock & use key</button></form>`);
    return;
  }
  if (value === 'sb-takeover-open') { await openTakeoverDialog(); return; }
  if (value.startsWith('sb-takeover-ask:')) {
    await api('server-backup-cloud-takeover', { instanceId: value.slice(16) });
    $('#dialog').close(); toast('Takeover requested. Approve it on Frameleaf Cloud, then check status.');
    await render(); return;
  }
  if (value === 'sb-takeover-check') {
    const res = await api('server-backup-cloud-takeover-check', {});
    state.serverBackup = res;
    toast(`Takeover status: ${res.takeover}.`);
    await render(); return;
  }
  if (value === 'sb-apply-restored') {
    const res = await api('server-backup-apply-restored', {});
    toast(`Restored backup settings applied${res.skipped?.length ? ` (${res.skipped.length} unreachable folders skipped)` : ''}.`);
    await render(); return;
  }
  if (value === 'sb-folder-add') {
    await openFolderDialog('Choose a folder to back up', defaultBrowseStart(), async chosenPath => {
      const cfg = currentSbSettings(state.serverBackup);
      if (!cfg.folders.includes(chosenPath)) cfg.folders.push(chosenPath);
      await saveSbSettings(cfg);
      $('#dialog').close(); toast(`Added ${chosenPath} to Server Backup.`); await render();
    });
    return;
  }
  if (value === 'sb-folder-add-media') {
    const mediaRoot = state.dashboard?.installation?.mounts?.find(m => m.target === '/data')?.source;
    if (!mediaRoot) throw new Error('Library media folder is unavailable');
    const cfg = currentSbSettings(state.serverBackup);
    if (!cfg.folders.includes(mediaRoot)) cfg.folders.push(mediaRoot);
    await saveSbSettings(cfg);
    toast(`Added ${mediaRoot} to Server Backup.`); await render(); return;
  }
  if (value.startsWith('sb-folder-remove:')) {
    const idx = Number(value.slice(17));
    const cfg = currentSbSettings(state.serverBackup);
    cfg.folders.splice(idx, 1);
    await saveSbSettings(cfg);
    toast('Folder removed from Server Backup.'); await render(); return;
  }
  if (value === 'sb-settings-open') { openSbSettingsDialog(); return; }
  if (value === 'sb-add-synology-exclusions') {
    const area = $('#dialog textarea[name="exclusions"]');
    if (!area) return;
    const lines = area.value.split('\n').map(s => s.trim()).filter(Boolean);
    const existing = new Set(lines);
    const missing = SYNOLOGY_SB_EXCLUSIONS.filter(item => !existing.has(item));
    if (!missing.length) { toast('Synology exclusions already included'); return; }
    area.value = [...lines, ...missing].join('\n');
    toast('Added Synology exclusions'); return;
  }
  if (value === 'copy-synology-proxy') {
    const text = synologyReverseProxySummary(currentLibraryPort());
    if (navigator.clipboard?.writeText) {
      try { await navigator.clipboard.writeText(text); toast('Reverse Proxy settings copied to clipboard.'); return; } catch {}
    }
    toast('Clipboard unavailable — copy the Reverse Proxy settings from the panel.'); return;
  }
  if (value === 'sb-turn-on') {
    const cfg = currentSbSettings(state.serverBackup);
    if (!cfg.folders.length) throw new Error('Add at least one folder before turning on Server Backup');
    await api('server-backup-turn-on', cfg);
    toast('Server Backup turned on.'); await render(); return;
  }
  if (value === 'sb-turn-off') { await api('server-backup-turn-off', {}); toast('Server Backup turned off.'); await render(); return; }
  if (value === 'sb-run') { await api('server-backup-run', {}); toast('Server backup started.'); await render(); return; }
  if (value === 'sb-check') { await api('server-backup-check', {}); toast('Backup check started.'); await render(); return; }
  if (value === 'sb-stop') { await api('server-backup-stop', {}); toast('Stop requested for Server Backup.'); await render(); return; }
  if (value.startsWith('sb-browse:')) { await renderSnapshotBrowserDialog(value.slice(10), []); return; }
  if (value.startsWith('sb-contents:')) { await openSnapshotContentsDialog(value.slice(12)); return; }

  // Settings, imports, containers & external folders
  if (value.startsWith('download:')) {
    dialog('Confirm protected export', `<form data-form="download" data-path="${esc(value.slice(9))}">${field('Current Manager password', 'password', '', 'password', 'required autocomplete="current-password"')}${notice('Keep the export private', 'Recovery configuration and keys contain secrets. Save them to a secure location.')}<button class="btn primary" type="submit">Download</button></form>`);
    return;
  }
  if (value === 'administrator') {
    dialog('Change Manager administrator', `<form data-form="administrator">${field('Administrator name', 'name', state.dashboard.administrator?.name, 'text', 'required maxlength="120"')}${field('Current password', 'password', '', 'password', 'required autocomplete="current-password"')}${field('New password (optional)', 'newPassword', '', 'password', 'minlength="14" autocomplete="new-password"')}<p>Changing credentials revokes existing sessions.</p><button class="btn primary" type="submit">Save administrator</button></form>`);
    return;
  }
  if (value === 'source-list') {
    const discovered = await api('sources');
    if (!discovered.sources.length) throw new Error('No supported Immich source was found');
    dialog('Import settings', table(['Installation', 'Needs attention', ''], discovered.sources.map(s => [esc(`${s.project || s.id.slice(0, 12)} · ${s.version}`), esc((s.unsupportedSettings || []).join(', ') || 'None'), button('Edit settings', `source-settings:${s.id}`)])));
    return;
  }
  if (value.startsWith('source-settings:')) { sourceSettings(value.slice(16), await api('source-settings', { sourceId: value.slice(16) })); return; }
  if (value.startsWith('source-reset:')) { sourceSettings(value.slice(13), await api('source-settings', { sourceId: value.slice(13), settings: null })); toast('Using the settings from your Immich installation.'); return; }
  if (value === 'containers') { await openContainerSettingsDialog(); return; }
  if (value === 'external-folders') { await openExternalFoldersDialog(); return; }
  if (value.startsWith('ext-folder-remove:')) {
    const idx = Number(value.slice(18));
    const { services } = await api('container-settings');
    const next = structuredClone(services || {});
    if (next['frameleaf-server']?.mounts) next['frameleaf-server'].mounts.splice(idx, 1);
    await api('container-settings', { services: next, key: state.requestKey || crypto.randomUUID() });
    $('#dialog').close(); state.page = 'Activity'; await refresh(); toast('External folder removed.'); return;
  }
  if (value === 'retry-setup') { await api('retry-setup', {}); await refresh(); return; }
  if (value === 'finish-setup') { await api('finish-setup', {}); await refresh(); return; }
  if (value === 'skip-setup') { await api('skip-setup', {}); await refresh(); toast('Library setup skipped.'); return; }
}

// ---------------------------------------------------------------------------
// Form Submission Dispatcher
// ---------------------------------------------------------------------------
async function submit(form) {
  const input = values(form), kind = form.dataset.form;
  if (kind === 'claim' || kind === 'login') {
    const result = await api(kind, input); form.reset(); state.csrf = result.csrf; await refresh(); return;
  }
  if (kind === 'folder-manual') {
    if (state.folderDialog?.onChoose) await state.folderDialog.onChoose(input.path.trim());
    return;
  }
  if (kind === 'review') {
    const choices = { ...input, kind: form.dataset.kind, port: Number(input.port), ml: input.ml === 'true', lifecycle: 'docker-only' };
    if (!choices.thumbnailsPath) delete choices.thumbnailsPath;
    const review = await api('review', choices);
    reviewed(form.dataset.kind === 'adopt' ? 'Review takeover' : 'Review installation', review, 'install', choices); return;
  }
  if (kind === 'photo-app-ente') {
    const { id } = await api('photo-app-folder', { kind: 'ente', path: input.path.trim(), key: crypto.randomUUID() });
    $('#dialog').close(); toast(`Ente export inspection started (${id.slice(0, 8)}).`);
    state.page = 'Activity'; await refresh(); return;
  }
  if (kind === 'photo-app-prepare') {
    const operationId = form.dataset.operation;
    const inspection = state.photoAppInspect?.inspection;
    if (!inspection) throw new Error('Inspection state expired; open review again');
    const owners = (inspection.owners || []).map((owner, idx) => ({
      sourceId: owner.sourceId,
      email: form.elements[`owner_email_${idx}`].value.trim(),
      ...(owner.restrictions?.length ? { acknowledgeRestrictions: !!form.elements[`owner_ack_${idx}`]?.checked } : {}),
    }));
    const approvedLossCodes = (inspection.losses || []).map((_, idx) => form.elements[`loss_${idx}`]?.checked ? form.elements[`loss_${idx}`].value : null).filter(Boolean);
    const review = await api('photo-app-prepare', {
      operationId,
      owners,
      approvedLossCodes,
      review: {
        name: input.name,
        tag: input.tag,
        mediaPath: input.mediaPath,
        databaseRoot: input.databaseRoot,
        port: Number(input.port),
        ml: input.ml === 'true',
      },
    });
    reviewed(`Review ${inspection.source.kind} import`, review, 'install', { operationId, owners: owners.length });
    return;
  }
  if (kind === 'restore-review') {
    const payload = { snapshot: form.dataset.snapshot, databaseRoot: input.databaseRoot };
    if (form.elements.thumbnailFallback?.checked) payload.thumbnailFallback = true;
    reviewed('Review database restore', await api('review-restore', payload), 'restore'); return;
  }
  if (kind === 'backup-delete') {
    await api('backup-delete', { id: form.dataset.id, password: input.password });
    form.reset(); $('#dialog').close(); toast('Database checkpoint deleted.'); await render(); return;
  }
  if (kind === 'storage-move-library') {
    reviewed('Review library move', await api('review-move', { root: input.root.trim() }), 'move-library'); return;
  }
  if (kind === 'storage-move-thumbs') {
    await openThumbMoveReview(input.root.trim(), !!form.elements.exact?.checked, input.fresh === 'true');
    return;
  }
  if (kind === 'resume-bootstrap') {
    const name = input.name.trim(), email = input.email.trim(), password = input.password ?? '';
    const passBytes = new TextEncoder().encode(password).length;
    if (password.length < 8 || passBytes > 72 || password.includes('\0')) throw new Error('Administrator password must be 8 to 72 bytes');
    await api('resume', { id: form.dataset.operation, bootstrap: { name, email, password } });
    form.reset(); $('#dialog').close(); await refresh(); return;
  }
  if (kind === 'storage-move-db') {
    reviewed('Review database move', await api('review-database-move', { databaseRoot: input.databaseRoot.trim() }), 'move-database'); return;
  }
  if (kind === 'source-settings') {
    sourceSettings(form.dataset.source, await api('source-settings', { sourceId: form.dataset.source, settings: json(form, 'settings') }));
    toast('Settings saved for this import.'); return;
  }
  if (kind === 'containers') {
    await api('container-settings', { services: json(form, 'services'), key: state.requestKey });
    $('#dialog').close(); state.page = 'Activity'; await refresh(); return;
  }
  if (kind === 'ext-folder-add') {
    const source = input.source.trim(), target = input.target.trim();
    if (!source.startsWith('/') || !target.startsWith('/')) throw new Error('Both host and container paths must start with /');
    const { services } = await api('container-settings');
    const next = structuredClone(services || {});
    next['frameleaf-server'] ??= { environment: {}, mounts: [] };
    next['frameleaf-server'].mounts ??= [];
    next['frameleaf-server'].mounts.push({ source, target, readOnly: !!form.elements.readOnly?.checked });
    await api('container-settings', { services: next, key: state.requestKey || crypto.randomUUID() });
    $('#dialog').close(); state.page = 'Activity'; await refresh(); toast('External folder added.'); return;
  }
  if (kind === 'unlock') { await api('unlock-backups', input); form.reset(); $('#dialog').close(); await render(); return; }
  if (kind === 'administrator') {
    if (!input.newPassword) delete input.newPassword;
    const result = await api('administrator', input); form.reset(); state.csrf = result.csrf; $('#dialog').close(); await refresh(); return;
  }
  if (kind === 'profile') {
    await api('profile', input); toast('Details saved locally.');
    if (input.account !== 'local') dialog('Frameleaf account', '<p>Your details are saved locally. Complete the account flow on Frameleaf Cloud.</p><a href="https://frameleaf.cloud" target="_blank" rel="noopener noreferrer">Open Frameleaf Cloud</a>');
    await refresh(false); return;
  }
  if (kind === 'download') {
    const blob = await api(form.dataset.path, input, true); form.reset();
    downloadBlob(blob, form.dataset.path === 'export' ? 'frameleaf-manager-recovery.json' : 'frameleaf-manager-recovery-key.txt');
    $('#dialog').close(); return;
  }
  // Server Backup forms
  if (kind === 'sb-location') {
    await api('server-backup-cloud-location', { locationId: input.locationId });
    toast('Cloud backup storage region saved.'); await render(); return;
  }
  if (kind === 'sb-settings') {
    const cfg = currentSbSettings(state.serverBackup);
    const exclusions = input.exclusions.split('\n').map(s => s.trim()).filter(Boolean);
    const tz = browserTimeZone();
    const next = {
      folders: cfg.folders,
      exclusions,
      schedule: { time: input.time.slice(0, 5), stop: input.stop ? input.stop.slice(0, 5) : null },
      ...(tz ? { timeZone: tz } : {}),
      limitMbps: input.limitMbps ? Number(input.limitMbps) : null,
      retention: { keepLast: Number(input.keepLast), keepDays: Number(input.keepDays), keepMonthly: Number(input.keepMonthly) },
    };
    await saveSbSettings(next);
    $('#dialog').close(); toast('Server Backup settings saved.'); await render(); return;
  }
  if (kind === 'sb-view-key') {
    const { code } = await api('server-backup-key', { password: input.password });
    form.reset(); showRecoveryKeyDialog(code, false); return;
  }
  if (kind === 'sb-key-copy-save') {
    await api('server-backup-key-copy', { password: input.password, passphrase: input.passphrase });
    form.reset(); $('#dialog').close(); toast('Locked recovery key copy saved in Frameleaf Cloud.'); await render(); return;
  }
  if (kind === 'sb-key-copy-remove') {
    await api('server-backup-key-copy', { password: input.password, passphrase: null });
    form.reset(); $('#dialog').close(); toast('Cloud key copy removed.'); await render(); return;
  }
  if (kind === 'sb-adopt-key') {
    await api('server-backup-adopt-key', { key: input.key.trim() });
    form.reset(); $('#dialog').close(); toast('Recovery key verified and loaded.'); await render(); return;
  }
  if (kind === 'sb-adopt-key-copy') {
    await api('server-backup-adopt-key-copy', { passphrase: input.passphrase });
    form.reset(); $('#dialog').close(); toast('Cloud key copy unlocked and loaded.'); await render(); return;
  }
  if (kind === 'sb-delete') {
    await api('server-backup-delete', { password: input.password });
    form.reset(); $('#dialog').close(); toast('Cloud backups scheduled for deletion (30-day hold active).'); await render(); return;
  }
  if (kind === 'sb-restore-items') {
    const browser = state.sbSnapshotBrowser;
    const selected = [...form.querySelectorAll('input[name="item"]:checked')].map(el => browser.entries[Number(el.value)]);
    if (!selected.length) throw new Error('Select at least one file or folder to restore');
    const items = selected.map(entry => [...browser.path, entry.name]);
    const into = form.elements.useCustomInto?.checked ? form.elements.into.value.trim() : null;
    if (form.elements.useCustomInto?.checked && !into) throw new Error('Enter a destination folder for restore');
    await api('server-backup-restore', { snapshot: browser.snapshot, items, into });
    $('#dialog').close(); toast('Restore started.'); await render(); return;
  }
  if (kind === 'sb-restore-contents') {
    const browser = state.sbSnapshotBrowser;
    const selected = [...form.querySelectorAll('input[name="folder"]:checked')].map(el => browser.contents[Number(el.value)]);
    if (!selected.length) throw new Error('Select at least one folder to restore');
    const items = selected.map(f => f.path.split('/').filter(Boolean));
    const into = form.elements.useCustomInto?.checked ? form.elements.into.value.trim() : null;
    if (form.elements.useCustomInto?.checked && !into) throw new Error('Enter a destination folder for restore');
    await api('server-backup-restore', { snapshot: browser.snapshot, items, into });
    $('#dialog').close(); toast('Folder restore started.'); await render(); return;
  }
}

// ---------------------------------------------------------------------------
// Global Event Listeners & Polling
// ---------------------------------------------------------------------------
async function run(work, control) {
  if (state.busy) return;
  state.busy = true; if (control) control.disabled = true; $('#toast').hidden = true;
  try { await work(); } catch (error) { toast(error.message); }
  finally {
    state.busy = false;
    if (control?.isConnected) control.disabled = control.dataset.action?.startsWith('apply:') && !$('#review-confirm')?.checked;
  }
}

document.addEventListener('click', event => {
  const copyBtn = event.target.closest('[data-copy-text]');
  if (copyBtn) { void run(() => copyText(copyBtn.dataset.copyText), copyBtn); return; }
  const synoPhotoBtn = event.target.closest('[data-pick-synology-photo]');
  if (synoPhotoBtn) {
    const chosen = synoPhotoBtn.dataset.pickSynologyPhoto;
    const mode = synoPhotoBtn.dataset.synologyPhotoMode;
    if (mode === 'external') {
      const sourceInput = $('#dialog input[name="source"]');
      const targetInput = $('#dialog input[name="target"]');
      if (sourceInput) sourceInput.value = chosen;
      if (targetInput && (!targetInput.value || targetInput.value === '/external/photos')) {
        const suffix = chosen.endsWith('/photo') ? 'synology-photos' : chosen.split('/').filter(Boolean).slice(-2).join('-').toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
        targetInput.value = `/external/${suffix || 'synology-photos'}`;
      }
      toast(`Pre-filled ${chosen}`);
      return;
    }
    const mediaSelect = $('#dialog select[name="mediaPath"]');
    if (mediaSelect) {
      if (![...mediaSelect.options].some(opt => opt.value === chosen)) {
        const opt = document.createElement('option');
        opt.value = chosen;
        opt.textContent = chosen;
        mediaSelect.appendChild(opt);
      }
      mediaSelect.value = chosen;
      toast(`Selected ${chosen}`);
      return;
    }
    void run(() => setup('install', '', chosen), synoPhotoBtn);
    return;
  }
  const dlKeyBtn = event.target.closest('[data-download-key]');
  if (dlKeyBtn) { downloadText(`${dlKeyBtn.dataset.downloadKey}\n`, 'frameleaf-server-backup-recovery-key.txt'); toast('Recovery key downloaded.'); return; }
  const browseBtn = event.target.closest('[data-browse-for]');
  if (browseBtn) { void run(() => loadInlineFolderBrowser(browseBtn.dataset.browseFor), browseBtn); return; }
  const closePicker = event.target.closest('[data-folder-close]');
  if (closePicker) {
    const box = document.querySelector(`[data-picker-for="${CSS.escape(closePicker.dataset.folderClose)}"]`);
    if (box) box.hidden = true;
    return;
  }
  const navBtn = event.target.closest('[data-folder-nav]');
  if (navBtn) {
    const [mode, targetKey] = splitPair(navBtn.dataset.folderNav);
    const targetPath = navBtn.dataset.path;
    void run(async () => {
      if (mode === 'inline') await loadInlineFolderBrowser(targetKey, targetPath);
      else await openFolderDialog(state.folderDialog.title, targetPath, state.folderDialog.onChoose, state.folderDialog.fallbackHint);
    }, navBtn);
    return;
  }
  const pickBtn = event.target.closest('[data-folder-pick]');
  if (pickBtn) {
    const [mode, targetKey] = splitPair(pickBtn.dataset.folderPick);
    const chosen = pickBtn.dataset.path;
    void run(async () => {
      if (mode === 'inline') {
        const input = document.getElementById(targetKey);
        if (input) input.value = chosen;
        const box = document.querySelector(`[data-picker-for="${CSS.escape(targetKey)}"]`);
        if (box) box.hidden = true;
      } else if (state.folderDialog?.onChoose) {
        await state.folderDialog.onChoose(chosen);
      }
    }, pickBtn);
    return;
  }
  const mkdirToggle = event.target.closest('[data-folder-mkdir-toggle]');
  if (mkdirToggle) {
    const box = document.querySelector(`[data-mkdir-box="${CSS.escape(mkdirToggle.dataset.folderMkdirToggle)}"]`);
    if (box) box.hidden = !box.hidden;
    return;
  }
  const mkdirBtn = event.target.closest('[data-folder-mkdir]');
  if (mkdirBtn) {
    const key = mkdirBtn.dataset.folderMkdir;
    const [mode, targetKey] = splitPair(key);
    const input = document.querySelector(`[data-mkdir-input="${CSS.escape(key)}"]`);
    const name = input?.value?.trim();
    if (!name) { toast('Enter a folder name.'); return; }
    void run(async () => {
      const listing = await api('create-folder', { path: mkdirBtn.dataset.path, name });
      if (mode === 'inline') {
        const box = document.querySelector(`[data-picker-for="${CSS.escape(targetKey)}"]`);
        if (box) box.innerHTML = renderFolderListingHtml(listing, 'inline', targetKey);
      } else {
        await openFolderDialog(state.folderDialog.title, listing.path, state.folderDialog.onChoose, state.folderDialog.fallbackHint);
      }
      toast(`Created ${listing.path}.`);
    }, mkdirBtn);
    return;
  }
  const sbUp = event.target.closest('[data-sb-browse-up]');
  if (sbUp && state.sbSnapshotBrowser) {
    void run(() => renderSnapshotBrowserDialog(state.sbSnapshotBrowser.snapshot, state.sbSnapshotBrowser.path.slice(0, -1)), sbUp);
    return;
  }
  const sbInto = event.target.closest('[data-sb-browse-into]');
  if (sbInto && state.sbSnapshotBrowser) {
    void run(() => renderSnapshotBrowserDialog(state.sbSnapshotBrowser.snapshot, [...state.sbSnapshotBrowser.path, sbInto.dataset.sbBrowseInto]), sbInto);
    return;
  }
  const ed = state.containerEditor;
  if (ed) {
    const csTab = event.target.closest('[data-cs-tab]');
    if (csTab) { ed.tab = csTab.dataset.csTab; ed.query = ''; ed.customName = ''; ed.customValue = ''; renderContainerSettingsDialog(); return; }
    if (event.target.closest('[data-cs-toggle-raw]')) {
      if (!ed.rawMode) ed.rawText = JSON.stringify(csSerializeDraft(ed), null, 2);
      ed.rawMode = !ed.rawMode;
      renderContainerSettingsDialog(); return;
    }
    if (event.target.closest('[data-cs-adopt-outside]')) {
      const out = ed.outside[ed.tab];
      if (out) {
        const cur = ed.draft[ed.tab];
        for (const [k, v] of out.environment) {
          const idx = cur.environment.findIndex(([n]) => n === k);
          if (idx === -1) cur.environment.push([k, v]);
          else cur.environment[idx] = [k, v];
        }
        for (const m of out.mounts) {
          if (!cur.mounts.some(x => x.target === m.target)) cur.mounts.push({ ...m });
        }
        delete ed.outside[ed.tab];
        renderContainerSettingsDialog();
      }
      return;
    }
    const csSuggest = event.target.closest('[data-cs-apply-suggestion]');
    if (csSuggest) {
      const name = csSuggest.dataset.csApplySuggestion, val = csSuggest.dataset.csValue;
      const cur = ed.draft[ed.tab];
      const idx = cur.environment.findIndex(([n]) => n === name);
      if (idx === -1) cur.environment.push([name, val]);
      else cur.environment[idx] = [name, val];
      renderContainerSettingsDialog(); return;
    }
    const csKnown = event.target.closest('[data-cs-add-known]');
    if (csKnown) {
      const name = csKnown.dataset.csAddKnown;
      const entry = H.catalogEntry(name);
      const cur = ed.draft[ed.tab];
      if (!cur.environment.some(([n]) => n === name)) {
        const def = entry?.type === 'switch' ? entry.default : entry?.type === 'choice' ? (entry.options[0] || '') : entry?.type === 'number' && /^\d+$/.test(entry.default) ? String(Number(entry.default) * (entry.unit || 1)) : '';
        cur.environment.push([name, def]);
      }
      ed.query = '';
      renderContainerSettingsDialog(); return;
    }
    const csUseName = event.target.closest('[data-cs-use-name]');
    if (csUseName) { ed.customName = csUseName.dataset.csUseName; renderContainerSettingsDialog(); return; }
    if (event.target.closest('[data-cs-add-custom]')) {
      const name = ed.customName.trim(), val = ed.customValue;
      if (name && !ed.draft[ed.tab].environment.some(([n]) => n === name)) {
        ed.draft[ed.tab].environment.push([name, val]);
        ed.customName = ''; ed.customValue = '';
        renderContainerSettingsDialog();
      }
      return;
    }
    const csEnvRm = event.target.closest('[data-cs-env-remove]');
    if (csEnvRm) { ed.draft[ed.tab].environment.splice(Number(csEnvRm.dataset.csEnvRemove), 1); renderContainerSettingsDialog(); return; }
    const csMountRm = event.target.closest('[data-cs-mount-remove]');
    if (csMountRm) { ed.draft[ed.tab].mounts.splice(Number(csMountRm.dataset.csMountRemove), 1); renderContainerSettingsDialog(); return; }
    const csLeave = event.target.closest('[data-cs-leave]');
    if (csLeave) {
      const targetPage = csLeave.dataset.csLeave;
      if (csIsDirty(ed)) {
        dialog('Leave without saving?', `<p>Your changes to the container settings will be lost.</p><div class="actions space-top"><button type="button" class="btn" data-cs-keep-editing="1">Keep editing</button><button type="button" class="btn primary" data-cs-confirm-leave="${esc(targetPage)}">Open ${esc(targetPage)}</button></div>`);
      } else {
        state.containerEditor = null; $('#dialog').close(); state.page = targetPage; void run(() => render());
      }
      return;
    }
    if (event.target.closest('[data-cs-keep-editing]')) { renderContainerSettingsDialog(); return; }
    const csConfirmLeave = event.target.closest('[data-cs-confirm-leave]');
    if (csConfirmLeave) {
      const targetPage = csConfirmLeave.dataset.csConfirmLeave;
      state.containerEditor = null; $('#dialog').close(); state.page = targetPage; void run(() => render()); return;
    }
    const csSave = event.target.closest('[data-cs-save]');
    if (csSave) {
      void run(async () => {
        await api('container-settings', { services: csSerializeDraft(ed), key: state.requestKey });
        state.containerEditor = null; $('#dialog').close(); state.page = 'Activity'; await refresh();
      }, csSave);
      return;
    }
  }
  const control = event.target.closest('[data-action]');
  if (control) void run(() => action(control.dataset.action), control);
});

document.addEventListener('submit', event => {
  if (event.target.dataset.form) {
    event.preventDefault();
    void run(() => submit(event.target), event.target.querySelector('[type=submit]'));
  }
});

document.addEventListener('input', event => {
  if (event.target.id === 'rollback-confirm-input') {
    const btn = $('#dialog [data-action^="apply-rollback:"]');
    if (btn) btn.disabled = event.target.value.trim().toLowerCase() !== 'go back';
    return;
  }
  const ed = state.containerEditor;
  if (!ed || ed.rawMode) return;
  if (event.target.id === 'cs-search') {
    ed.query = event.target.value;
    const pos = event.target.selectionStart;
    renderContainerSettingsDialog();
    const el = $('#cs-search');
    if (el) { el.focus(); el.setSelectionRange(pos, pos); }
    return;
  }
  if (event.target.id === 'cs-custom-name') {
    ed.customName = event.target.value;
    const pos = event.target.selectionStart;
    renderContainerSettingsDialog();
    const el = $('#cs-custom-name');
    if (el) { el.focus(); el.setSelectionRange(pos, pos); }
    return;
  }
  if (event.target.id === 'cs-custom-value') { ed.customValue = event.target.value; return; }
  if (event.target.dataset.csMemory) { ed.draft[ed.tab].memory = event.target.value; const btn = $('[data-cs-save]'); if (btn) btn.disabled = csHasInvalid(ed) || !csIsDirty(ed); return; }
  if (event.target.dataset.csCpus) { ed.draft[ed.tab].cpus = event.target.value; const btn = $('[data-cs-save]'); if (btn) btn.disabled = csHasInvalid(ed) || !csIsDirty(ed); return; }
  if (event.target.dataset.csEnv !== undefined && event.target.tagName === 'INPUT') {
    const idx = Number(event.target.dataset.csEnv);
    const unit = Number(event.target.dataset.csUnit || 0);
    const raw = event.target.value;
    ed.draft[ed.tab].environment[idx][1] = unit && /^\d+(\.\d+)?$/.test(raw) ? String(Math.round(Number(raw) * unit)) : raw;
    const btn = $('[data-cs-save]');
    if (btn) btn.disabled = csHasInvalid(ed) || !csIsDirty(ed);
  }
});

document.addEventListener('change', event => {
  if (event.target.id === 'review-confirm') {
    const applyBtn = $('#dialog [data-action^="apply:"]');
    if (applyBtn) applyBtn.disabled = !event.target.checked;
  }
  if (event.target.name === 'fresh' && event.target.form?.dataset.form === 'storage-move-thumbs') {
    for (const card of event.target.form.querySelectorAll('.choice-card')) {
      card.classList.toggle('checked', card.querySelector('input')?.checked);
    }
  }
  if (event.target.name === 'thumb-move-mode' && state.thumbMove) {
    const fresh = event.target.value === 'fresh';
    if (fresh !== state.thumbMove.fresh) {
      void run(() => openThumbMoveReview(state.thumbMove.root, state.thumbMove.exact, fresh, state.thumbMove.from));
    }
    return;
  }
  const ed = state.containerEditor;
  if (ed && !ed.rawMode) {
    if (event.target.dataset.csEnv !== undefined) {
      const idx = Number(event.target.dataset.csEnv);
      const unit = Number(event.target.dataset.csUnit || 0);
      const raw = event.target.value;
      ed.draft[ed.tab].environment[idx][1] = unit && /^\d+(\.\d+)?$/.test(raw) ? String(Math.round(Number(raw) * unit)) : raw;
      renderContainerSettingsDialog(); return;
    }
    if (event.target.dataset.csMountPurpose !== undefined) {
      ed.draft[ed.tab].mounts[Number(event.target.dataset.csMountPurpose)].purpose = event.target.value;
      renderContainerSettingsDialog(); return;
    }
    if (event.target.dataset.csMountRo !== undefined) {
      ed.draft[ed.tab].mounts[Number(event.target.dataset.csMountRo)].readOnly = event.target.checked;
      renderContainerSettingsDialog(); return;
    }
  }
  if (event.target.id === 'sb-restore-custom') {
    const custom = event.target.checked;
    const wrap = $('#sb-restore-into-wrap');
    if (wrap) wrap.hidden = !custom;
    for (const box of document.querySelectorAll('#dialog input[name="folder"][data-unreachable="1"]')) {
      box.disabled = !custom;
      if (!custom) box.checked = false;
    }
  }
  if (event.target.id === 'sourceId' && event.target.form?.dataset.kind === 'adopt') {
    const chosen = state.existingServers.find(s => s.id === event.target.value);
    if (chosen) {
      if (event.target.form.elements.name) event.target.form.elements.name.value = chosen.project || 'My library';
      if (event.target.form.elements.port) event.target.form.elements.port.value = String(chosen.port ?? state.dashboard?.suggestedPort ?? 2283);
      if (event.target.form.elements.ml) event.target.form.elements.ml.value = (typeof chosen.ml === 'boolean' ? chosen.ml : hasGpu(state.dashboard?.host?.acceleration)) ? 'true' : 'false';
    }
  }
});

// Poll operation journal and live Server Backup progress without disturbing forms or open dialogs.
setInterval(() => {
  if (!state.authenticated || state.busy || state.polling || document.hidden || $('#dialog').open) return;
  const opRunning = (state.dashboard?.operations || []).some(op => op.state === 'running');
  const sbActive = !!(state.serverBackup?.running || state.serverBackup?.cloud?.state === 'linking' || state.serverBackup?.cloud?.takeover);
  if (!opRunning && !sbActive) return;
  state.polling = true;
  const work = async () => {
    if (state.page === 'Server backup' && state.serverBackup?.cloud?.state === 'linking') {
      await api('server-backup-cloud-check', {}).catch(() => {});
    }
    if (state.page === 'Server backup' && state.serverBackup?.cloud?.takeover) {
      await api('server-backup-cloud-takeover-check', {}).catch(() => {});
    }
    const shouldRender = ['Overview', 'Services', 'Activity', 'Server backup', 'Storage'].includes(state.page);
    await refresh(shouldRender);
  };
  void work().catch(() => {}).finally(() => { state.polling = false; });
}, 5_000);

window.addEventListener('hashchange', () => {
  const next = pageFromHash() || 'Overview';
  if (next === state.page) return;
  state.page = next;
  if ($('#dialog')?.open) $('#dialog').close();
  if (state.authenticated) void run(() => render());
});

void boot();
