'use strict';
const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const state = {
  page: 'Overview',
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
const DEFAULT_SB_SETTINGS = {
  folders: [],
  exclusions: ['*.tmp', 'cache/', 'Cache/', '.Trash-*/', 'node_modules/'],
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
  const response = await fetch(path === 'claim' ? '/webman/3rdparty/FrameleafManager/setup.cgi' : `manager-api/${path}`, {
    method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: body === undefined ? {} : {
      'Content-Type': 'application/json',
      'X-CSRF-Token': state.csrf,
      ...(path === 'claim' ? { 'X-SYNO-TOKEN': dsmToken() } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    if (response.status === 401 && state.authenticated) { resetSessionState(); await boot(); }
    const msg = error.code ? `${error.code.replaceAll('_', ' ')}${error.detail ? ` (${error.detail})` : ''}` : `Manager request failed (${response.status})`;
    const err = new Error(msg);
    err.status = response.status; err.code = error.code || ''; err.detail = error.detail || '';
    throw err;
  }
  return download ? response.blob() : response.json();
}

async function refresh(renderPage = true) {
  const dashboard = await api('dashboard');
  state.dashboard = dashboard; state.csrf = dashboard.csrf; state.authenticated = true;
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
  } catch (error) { $('#connection').textContent = 'Manager unavailable'; $('#content').textContent = `Manager unavailable: ${error.message}`; }
}

// ---------------------------------------------------------------------------
// Reusable Folder Browser (inline inside forms or standalone modal)
// ---------------------------------------------------------------------------
function defaultBrowseStart() {
  const d = state.dashboard;
  return d?.installation?.mounts?.[0]?.source || d?.storageRoots?.[0] || '/volume1';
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
      } else if (op.state === 'running' && op.kind === 'move-library') {
        actions.push(button('Stop move', `stop-move:${op.id}`, false, false, 'danger'));
      } else if (['failed', 'interrupted'].includes(op.state)) {
        actions.push(button('Retry', `resume:${op.id}`));
        actions.push(button('Review cancellation', `cancel:${op.id}`));
      }
      const tone = op.state === 'done' || op.state === 'completed' ? 'ok' : op.state === 'running' || op.state === 'awaiting-review' ? 'warn' : op.state === 'failed' || op.state === 'interrupted' ? 'err' : 'muted';
      return [esc(op.kind), esc(date(op.createdAt)), badge(op.state, tone), esc(op.error || op.step || 'Complete'), actions.join(' ')];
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
  const statusBadge = sb.running
    ? badge(`${sb.running.kind === 'restore' ? 'Restoring' : 'Backing up'}…`, 'warn')
    : sb.state === 'on'
      ? badge('Active', 'ok')
      : cloudLinked ? badge('Off', 'muted') : badge('Not connected', 'muted');
  const detail = sb.running
    ? `${fmtSize(sb.running.bytes)}${sb.running.totalBytes ? ` of ${fmtSize(sb.running.totalBytes)}` : ''} · ${sb.running.files} files`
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
    const speed = sb.running.bytesPerSecond > 0 ? `${fmtSize(sb.running.bytesPerSecond)}/s` : 'Starting…';
    html += panel(
      sb.running.kind === 'restore' ? 'Restore in progress' : 'Server backup in progress',
      `<div class="row">${badge('Running', 'warn')}<span>${esc(sb.running.trigger === 'schedule' ? 'Scheduled run' : 'Manual run')} · started ${esc(date(sb.running.startedAt))}</span><div class="grow"></div>${button('Stop', 'sb-stop', false, false, 'danger')}</div><div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div><p class="small muted">${esc(fmtSize(sb.running.bytes))}${sb.running.totalBytes ? ` of ${esc(fmtSize(sb.running.totalBytes))} (${pct}%)` : ''} · ${esc(sb.running.files)} files · ${esc(speed)} · ${esc(fmtEta(sb.running.secondsLeft))}</p>`,
    );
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
  const statusSummary = `<div class="stat-grid"><div class="stat-card"><span>Status</span><strong>${sb.state === 'on' ? 'On' : 'Off'}</strong></div><div class="stat-card"><span>Last backup</span><strong>${sb.last ? esc(`${sb.last.state} · ${date(sb.last.at)}`) : 'Never'}</strong></div><div class="stat-card"><span>Next scheduled</span><strong>${sb.next ? esc(date(sb.next)) : 'Off'}</strong></div><div class="stat-card"><span>Snapshots</span><strong>${(sb.snapshots || []).length}</strong></div></div>${sb.last?.error ? notice('Last backup problem', sb.last.error.replaceAll('_', ' '), true) : ''}`;
  const primaryActions = `<div class="actions space-top">${sb.state === 'on' ? `${button('Back up now', 'sb-run', true, !!sb.running || !linked || needsLocation)}${button('Turn off', 'sb-turn-off', false, !!sb.running)}` : button('Turn on Server Backup', 'sb-turn-on', true, !!sb.running || !linked || needsLocation || cfg.folders.length === 0)}${button('Edit schedule & retention', 'sb-settings-open', false, !!sb.running)}</div>`;
  html += panel('Backup status', statusSummary + primaryActions);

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
    `<dl class="kv"><dt>Daily start time</dt><dd>${esc(cfg.schedule.time)}${cfg.schedule.stop ? ` (stop at ${esc(cfg.schedule.stop)})` : ''}${cfg.timeZone ? ` · ${esc(cfg.timeZone)}` : ''}</dd><dt>Upload bandwidth limit</dt><dd>${cfg.limitMbps ? `${esc(cfg.limitMbps)} Mbps` : 'Unlimited'}</dd><dt>Retention</dt><dd>Keep last ${esc(cfg.retention.keepLast)}, ${esc(cfg.retention.keepDays)} daily, ${esc(cfg.retention.keepMonthly)} monthly</dd><dt>Exclusions</dt><dd class="mono">${esc(cfg.exclusions.join(', ') || 'None')}</dd></dl>`,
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
    'Backup & restore history',
    runs.length
      ? table(
          ['Job', 'Trigger', 'Started', 'State', 'Details'],
          runs.map(r => {
            const tone = r.state === 'done' ? 'ok' : r.state === 'running' ? 'warn' : r.state === 'failed' ? 'err' : 'muted';
            let summary = r.error ? r.error.replaceAll('_', ' ') : '';
            if (r.outcome?.kind === 'backup') {
              summary = `${r.outcome.files} files · ${fmtSize(r.outcome.storedBytes)} stored${r.outcome.problems ? ` · ${r.outcome.problems} warnings` : ''}${r.outcome.removed ? ` · ${r.outcome.removed} pruned` : ''}`;
            } else if (r.outcome?.kind === 'restore') {
              summary = `${r.outcome.files} files · ${fmtSize(r.outcome.bytes)} restored${r.outcome.movedAside ? ` · ${r.outcome.movedAside} existing moved aside` : ''}`;
            }
            return [esc(r.kind), esc(r.trigger === 'schedule' ? 'Scheduled' : 'Manual'), esc(date(r.startedAt)), badge(r.state, tone), esc(summary || '—')];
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
    const runningMove = (d.operations || []).find(op => op.kind === 'move-library' && op.state === 'running');
    if (usage) {
      const thumbMissing = usage.thumbnails?.missing === true;
      const dbSuggest = usage.suggestions?.database?.status === 'found' ? `Faster drive available: ${usage.suggestions.database.drive.path}` : '';
      const thumbSuggest = usage.suggestions?.thumbs?.status === 'found' ? `Faster drive available: ${usage.suggestions.thumbs.drive.path}` : '';
      const rows = [
        [
          'Photos & videos',
          `<span class="mono">${esc(usage.media?.path || install.mounts?.[0]?.source)}</span>`,
          esc(usage.media?.bytes !== null && usage.media?.bytes !== undefined ? fmtSize(usage.media.bytes) : 'Unavailable'),
          runningMove ? button('Stop move', `stop-move:${runningMove.id}`, false, false, 'danger') : button('Move library', 'storage-move-library'),
        ],
        [
          'Thumbnails',
          `<span class="mono">${esc(usage.thumbnails?.path || 'With photos')}</span>${usage.thumbnails?.own ? ' ' + badge('Own folder', 'ok') : ' ' + badge('With photos', 'muted')}${thumbMissing ? ' ' + badge('Drive missing', 'err') : ''}${thumbSuggest ? `<small>${esc(thumbSuggest)}</small>` : ''}`,
          esc(usage.thumbnails?.bytes !== null && usage.thumbnails?.bytes !== undefined ? `${fmtSize(usage.thumbnails.bytes)}${usage.thumbnails.files !== null ? ` (${usage.thumbnails.files} files)` : ''}` : 'Measuring…'),
          thumbMissing ? button('Put thumbnails back with photos', 'storage-thumbs-home', true) : button('Move thumbnails', 'storage-move-thumbs'),
        ],
        [
          'Database',
          `<span class="mono">${esc(install.databasePath || usage.database?.path)}</span>${dbSuggest ? `<small>${esc(dbSuggest)}</small>` : ''}`,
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
      html += notice('Retained library folders', d.retainedMedia.map(m => m.previous || m.path || JSON.stringify(m)).join('\n'), true);
    }
  } else {
    html += notice('Database storage', `Detected database parent: ${d.databaseStorage?.suggestedPath || 'Unavailable'}`);
    html += notice('Media locations', (d.storageRoots || []).join('\n'));
  }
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
    if (d.librarySetup && !d.onboardingFinished) {
      body += notice('Library preparation', `Current phase: ${d.librarySetup.phase || 'Unavailable'}. Setup finishes only when the server confirms readiness.`);
    }
    if ((d.otherWriters || []).length) {
      body += notice('Other containers writing to library folders', d.otherWriters.map(w => typeof w === 'string' ? w : `${w.name || w.container || 'Container'}: ${w.path || w.source || ''}`).join(', '), true);
    }
    if (d.autoUpdateFailure) {
      body += notice('Automatic update could not start', `${(d.autoUpdateFailure.code || '').replaceAll('_', ' ')} (${date(d.autoUpdateFailure.at)})`, true);
    }
    if (d.importedGallery?.counts) {
      const c = d.importedGallery.counts;
      const skipped = d.importedGallery.notImported?.length ? ` Not imported: ${d.importedGallery.notImported.join(', ')}.` : '';
      body += notice('Noodle Gallery import summary', `Carried ${c.spaces ?? 0} spaces, ${c.members ?? 0} members, ${c.spacePhotos ?? 0} space photos, ${c.people ?? 0} people, ${c.favourites ?? 0} favourites, and ${c.pets ?? 0} pets.${skipped}`);
    }
    if ((d.retainedMedia || []).length) {
      body += notice('Previous library folder retained', 'Your earlier media folder from a library move is still kept on disk. Inspect Storage for details.');
    }
    body += serverBackupOverviewCard();
    body += panel('Processing', `<p><strong>${esc(processor(d.host?.acceleration))}</strong></p><p class="small muted">${hasGpu(d.host?.acceleration) ? 'Detected on this server.' : 'No supported graphics card detected.'}${install?.ml ? (hasGpu(d.host?.acceleration) ? ' Machine learning uses it.' : ' Machine learning runs on the CPU.') : ''}</p>`);
    const others = (d.installations || []).filter(item => !item.current);
    if (others.length) {
      body += panel('Other libraries on this server', table(['Library', 'Status', 'Open', 'Manager'], others.map(item => [esc(item.name), item.running ? 'Running' : 'Stopped', item.appPort ? link(localLink(state.dashboard.appUrl, item.appPort), `Port ${item.appPort}`) : 'Unavailable', link(localLink(item.managerUrl), 'Open Manager')])));
    }
    body += panel('Recent activity', operationsTable());
  }

  if (state.page === 'Library setup') {
    if (install) {
      const setup = d.librarySetup;
      body = panel('Your library', `<p>Open the library to complete its administrator and processing setup. Follow the native app's server-link flow.</p><div class="actions space-top">${button('Open library', 'open-library', true, !d.appUrl)}${button('Refresh preparation', 'retry-setup')}${button('Finish setup', 'finish-setup', true, !setup?.canFinish)}${d.onboardingFinished ? '' : button('Skip setup', 'skip-setup')}</div>`)
        + notice('Library preparation', `Current phase: ${setup?.phase || 'Unavailable'}`)
        + panel('Your details', `<form data-form="profile">${field('First name', 'firstName', d.profile?.firstName, 'text', 'required maxlength="80"')}${field('Last name', 'lastName', d.profile?.lastName, 'text', 'maxlength="80"')}${field('Email', 'email', d.profile?.email, 'email', 'required')}${select('Frameleaf account', 'account', [['local', 'Keep these details locally'], ['existing', 'I have a Frameleaf account'], ['create', 'Create a Frameleaf account']], d.profile?.account || 'local')}<button class="btn primary" type="submit">Save details</button></form>`);
    } else {
      const releases = await api('releases');
      body = existingServerPanel()
        + awaitingPhotoAppPanel()
        + panel(
          'Set up your library',
          `<div class="actions">${button('Create a new library', 'setup:install', true)}${state.existingServers.length ? button('Add existing Frameleaf server', 'setup:adopt') : ''}${button('Import an Immich library', 'setup:import')}${button('Import from another photo app', 'photo-apps')}${button('Restore a database backup', 'page:Database backups')}${button('Import settings', 'source-list')}</div><p class="small muted space-top">Before importing from Immich or Noodle Gallery, you can review or adjust the server settings Manager copies. Other self-hosted photo apps (PhotoPrism, Photoview, PiGallery2, Lychee, Nextcloud, Piwigo, LibrePhotos, and Ente Photos exports) are supported in Beta.</p>`,
        )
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
  }

  if (state.page === 'Updates') {
    const releases = await api('releases');
    const auto = d.autoUpdate !== false;
    const rollback = d.rollback?.available
      ? panel('Go back to previous release', `<p>Previous release: ${esc(d.rollback.previous)}. Available until ${esc(date(d.rollback.until))}.</p><div class="actions space-top">${button('Review rollback', 'review-rollback')}</div>`)
      : '';
    body = notice('Current release', install?.release || 'No library installed')
      + (d.autoUpdateFailure ? notice('Last automatic update check failed', `${(d.autoUpdateFailure.code || '').replaceAll('_', ' ')} (${date(d.autoUpdateFailure.at)})`, true) : '')
      + panel('Automatic updates', `<p>${auto ? 'Automatic updates are enabled.' : 'Automatic updates are disabled.'}</p><div class="actions space-top">${button(auto ? 'Disable automatic updates' : 'Enable automatic updates', `auto-update:${auto ? 'false' : 'true'}`, false, !install)}</div>`)
      + rollback
      + panel('Eligible releases', releases.length ? table(['Release', 'Published', 'Action'], releases.map(release => [esc(release.tag), esc(date(release.publishedAt)), button('Review update', `update:${release.tag}`, false, !install || install.release === release.tag)])) : '<p>No eligible application releases are currently offered.</p>');
  }

  if (state.page === 'Activity') {
    body = panel('Operation history', operationsTable());
  }

  if (state.page === 'Settings') {
    body = panel('Manager administrator', `<p>${esc(d.administrator?.name)}</p><div class="actions space-top">${button('Change administrator', 'administrator')}${button('Sign out', 'logout')}</div>`)
      + panel('Access', `<dl class="kv"><dt>Manager HTTPS</dt><dd>${esc(d.managerOrigin)}</dd><dt>Host</dt><dd>${esc(d.host?.name)}</dd><dt>Database backups</dt><dd>${esc(d.backupRoot)}</dd></dl>`)
      + panel('Recovery', `${button('Export protected configuration', 'download:export')}`);
  }

  $('#content').innerHTML = `<div class="page-head"><h1>${esc(state.page)}</h1></div>${body}`;
}

// ---------------------------------------------------------------------------
// Library Setup & Photo App Import Dialogs
// ---------------------------------------------------------------------------
async function setup(kind, preselectedId = '') {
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
  const galleryPreview = kind === 'import'
    ? discovered.sources.filter(s => s.gallery?.counts).map(s => {
        const c = s.gallery.counts;
        const skipped = s.gallery.notImported?.length ? ` Not imported: ${s.gallery.notImported.join(', ')}.` : '';
        return notice(`${s.product} preview (${s.project || s.id.slice(0, 12)})`, `Will carry ${c.spaces ?? 0} spaces, ${c.members ?? 0} members, ${c.spacePhotos ?? 0} space photos, ${c.people ?? 0} people, ${c.favourites ?? 0} favourites, and ${c.pets ?? 0} pets.${skipped}`);
      }).join('')
    : '';
  dialog(
    kind === 'import' ? 'Import an Immich library' : 'Create a new library',
    `<form data-form="review" data-kind="${kind}">${field('Library name', 'name', 'My library', 'text', 'required maxlength="120"')}${select('Release', 'tag', releases.map(r => [r.tag, r.tag]))}${kind === 'import' ? select('Source installation', 'sourceId', discovered.sources.map(s => [s.id, `${s.product || 'Immich'} · ${s.project || s.id.slice(0, 12)} · ${s.version}`])) : select('Media folder', 'mediaPath', mediaChoices)}${pathField('Database parent folder', 'databaseRoot', d.databaseStorage?.suggestedPath, 'required')}${kind === 'install' ? pathField('Thumbnails folder (optional)', 'thumbnailsPath', '', 'placeholder="Leave blank to keep thumbnails with photos"', 'Put thumbnails on a faster SSD volume if available.') : ''}${field('Library web port', 'port', String(d.suggestedPort ?? 2283), 'number', 'required min="1024" max="65535"')}${select('Machine learning', 'ml', [['true', 'Enabled'], ['false', 'Disabled']], hasGpu(d.host?.acceleration) ? 'true' : 'false')}<p class="small muted">Processing: ${esc(processor(d.host?.acceleration))}</p>${galleryPreview}${notice('Preserve original storage', 'Manager creates a fresh PostgreSQL 19 directory. Imported media stays in place. The review checks the source, release, disk paths, backup and service cutover before installation.')}<button class="btn primary" type="submit">Review installation</button></form>`,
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
    `<form data-form="sb-settings"><div class="split">${field('Daily start time (24h HH:MM)', 'time', cfg.schedule.time, 'time', 'required')}${field('Optional stop window (HH:MM)', 'stop', cfg.schedule.stop || '', 'time', '', 'Leave blank to let scheduled backups run to completion.')}</div><div class="split">${field('Upload speed limit (Mbps)', 'limitMbps', cfg.limitMbps ?? '', 'number', 'min="0.5" max="10000" step="0.5" placeholder="Unlimited"')}${field('Keep latest snapshots', 'keepLast', cfg.retention.keepLast, 'number', 'required min="1" max="100"')}</div><div class="split">${field('Keep daily snapshots (days)', 'keepDays', cfg.retention.keepDays, 'number', 'required min="0" max="3650"')}${field('Keep monthly snapshots (months)', 'keepMonthly', cfg.retention.keepMonthly, 'number', 'required min="0" max="120"')}</div>${textarea('Exclusions (one pattern per line)', 'exclusions', cfg.exclusions.join('\n'), 'placeholder="*.tmp\ncache/"', 6)}<div class="actions space-top"><button class="btn primary" type="submit">Save settings</button></div></form>`,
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
  const { services } = await api('container-settings');
  const mounts = (services?.['frameleaf-server']?.mounts || []);
  const rows = mounts.map((m, idx) => [
    `<span class="mono">${esc(m.source)}</span>`,
    `<span class="mono">${esc(m.target)}</span>`,
    m.readOnly ? badge('Read-only', 'ok') : badge('Read/Write', 'warn'),
    button('Remove', `ext-folder-remove:${idx}`, false, false, 'danger'),
  ]);
  dialog(
    'External photo folders',
    `<p class="small muted">Mount additional shared folders from your Synology NAS into <code>frameleaf-server</code> (usually read-only under <code>/external/…</code>). Saving restarts the library services with the updated mounts.</p><div class="space-top">${rows.length ? table(['Host folder', 'Container path', 'Access', 'Action'], rows) : '<p class="muted">No external folders configured.</p>'}</div><form class="space-top" data-form="ext-folder-add"><h3>Add external folder</h3>${pathField('Host folder on NAS', 'source', defaultBrowseStart(), 'required placeholder="/volume1/family-archive"')}${field('Mount path inside server', 'target', '/external/photos', 'text', 'required placeholder="/external/archive"')}<label class="inline-check"><input type="checkbox" name="readOnly" checked>Mount read-only (recommended)</label><button class="btn primary" type="submit">Add & apply</button></form>`,
    true,
  );
  state.requestKey = crypto.randomUUID();
}

// ---------------------------------------------------------------------------
// Action Dispatcher
// ---------------------------------------------------------------------------
async function saveSbSettings(nextSettings) {
  state.serverBackup = await api('server-backup-settings', nextSettings);
}

async function action(value) {
  if (value === 'close-dialog') { $('#dialog').close(); return; }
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
    dialog('Connection checks', table(['Check', 'Status', 'Detail'], (checks || []).map(c => [esc(c.name), c.ok === true ? badge('OK', 'ok') : c.ok === false ? badge('Problem', 'err') : badge('Note', 'muted'), esc(c.detail)])), true); return;
  }
  if (value === 'diagnostics-report') {
    const blob = await api('diagnostics-report', {}, true);
    downloadBlob(blob, `frameleaf-troubleshooting-${new Date().toISOString().slice(0, 10)}.txt`);
    toast('Troubleshooting report downloaded.'); return;
  }
  if (value.startsWith('auto-update:')) { await api('auto-update', { enabled: value.slice(12) === 'true' }); await refresh(); toast('Automatic update preference saved.'); return; }
  if (value === 'review-rollback') { reviewed('Review rollback', await api('review-rollback', {}), 'rollback'); return; }
  if (value.startsWith('logs:')) { const logs = await api('logs', { id: value.slice(5) }); dialog('Service log', `<pre class="log">${esc(logs.logs)}</pre>`, true); return; }
  if (value.startsWith('resume:')) { await api('resume', { id: value.slice(7) }); await refresh(); return; }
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
    dialog('Move thumbnails folder', `<form data-form="storage-move-thumbs">${pathField('Destination folder', 'root', defaultBrowseStart(), 'required', 'Choose a folder on a faster SSD volume. Photos stay where they are.')}<label class="inline-check"><input type="checkbox" name="exact" checked>Put thumbnails directly inside this folder</label><button class="btn primary" type="submit">Review thumbnail move</button></form>`);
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
  if (value === 'sb-turn-on') {
    const cfg = currentSbSettings(state.serverBackup);
    if (!cfg.folders.length) throw new Error('Add at least one folder before turning on Server Backup');
    await api('server-backup-turn-on', cfg);
    toast('Server Backup turned on.'); await render(); return;
  }
  if (value === 'sb-turn-off') { await api('server-backup-turn-off', {}); toast('Server Backup turned off.'); await render(); return; }
  if (value === 'sb-run') { await api('server-backup-run', {}); toast('Server backup started.'); await render(); return; }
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
  if (value === 'containers') {
    const { services, stack, outside } = await api('container-settings');
    const outsideNames = Array.isArray(outside) ? outside : Object.keys(outside || {});
    const outsideBanner = outsideNames.length ? notice('Containers changed outside Manager', `Modified outside Manager: ${outsideNames.join(', ')}. Saving settings reapplies Manager’s configuration.`, true) : '';
    const stackBlock = stack ? `<details class="small-top"><summary class="small muted">View rendered Compose stack</summary><pre class="review-json small-top">${esc(typeof stack === 'string' ? stack : JSON.stringify(stack, null, 2))}</pre></details>` : '';
    dialog('Container settings', `${outsideBanner}<form data-form="containers"><p>Extra environment, folders, memory and CPU limits per service: <code>frameleaf-server</code>, <code>frameleaf-machine-learning</code> and <code>database</code>. Manager keeps its own folders and database settings.</p>${textarea('Settings (JSON)', 'services', JSON.stringify(services ?? {}, null, 2))}<div class="actions space-top"><button class="btn primary" type="submit">Apply settings</button>${button('External folders', 'external-folders')}</div></form>${stackBlock}`, true);
    state.requestKey = crypto.randomUUID(); return;
  }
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
    reviewed('Review thumbnail move', await api('review-thumbnail-move', { root: input.root.trim(), exact: !!form.elements.exact?.checked }), 'move-thumbnails'); return;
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
  const control = event.target.closest('[data-action]');
  if (control) void run(() => action(control.dataset.action), control);
});

document.addEventListener('submit', event => {
  if (event.target.dataset.form) {
    event.preventDefault();
    void run(() => submit(event.target), event.target.querySelector('[type=submit]'));
  }
});

document.addEventListener('change', event => {
  if (event.target.id === 'review-confirm') {
    const applyBtn = $('#dialog [data-action^="apply:"]');
    if (applyBtn) applyBtn.disabled = !event.target.checked;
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

void boot();
