'use strict';
const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const state = { page: 'Overview', dashboard: null, csrf: '', authenticated: false, requestKey: null, busy: false, polling: false, existingServers: [] };
const pages = ['Overview', 'Library setup', 'Services', 'Storage', 'Database backups', 'Updates', 'Activity', 'Settings'];
const button = (label, action, primary = false, disabled = false) => `<button class="btn ${primary ? 'primary' : ''}" data-action="${esc(action)}" ${disabled ? 'disabled' : ''}>${esc(label)}</button>`;
const panel = (title, body) => `<section class="panel"><div class="panel-head"><h2>${esc(title)}</h2></div><div class="panel-body">${body}</div></section>`;
const notice = (title, text) => `<div class="notice"><div><strong>${esc(title)}</strong><p>${esc(text)}</p></div></div>`;
const field = (label, name, value = '', type = 'text', extra = '') => `<div class="field"><label for="${esc(name)}">${esc(label)}</label><input id="${esc(name)}" name="${esc(name)}" type="${type}" value="${esc(value)}" ${extra}></div>`;
const select = (label, name, choices) => `<div class="field"><label for="${esc(name)}">${esc(label)}</label><select id="${esc(name)}" name="${esc(name)}" required>${choices.map(([value, text]) => `<option value="${esc(value)}">${esc(text)}</option>`).join('')}</select></div>`;
const table = (headings, rows) => `<div class="table-wrap"><table><thead><tr>${headings.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const textarea = (label, name, value = '', extra = '') => `<div class="field"><label for="${esc(name)}">${esc(label)}</label><textarea id="${esc(name)}" name="${esc(name)}" rows="12" spellcheck="false" ${extra}>${esc(value)}</textarea></div>`;
const processors = { cuda: 'NVIDIA GPU', rocm: 'AMD GPU', openvino: 'Intel GPU' };
const hasGpu = acceleration => Object.hasOwn(processors, acceleration ?? '');
const processor = acceleration => hasGpu(acceleration) ? processors[acceleration] : 'CPU processing';
// Links to other libraries on this server stay on the DSM hostname, like the library link.
function localLink(base, port) {
  try {
    const url = new URL(base ?? location.origin);
    if (!['http:', 'https:'].includes(url.protocol) || url.hostname !== location.hostname || url.username || url.password) return '';
    if (port) { url.protocol = 'http:'; url.port = String(port); }
    return url.origin;
  } catch { return ''; }
}
const link = (href, text) => href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>` : 'Unavailable';
const json = (form, name) => { try { const value = JSON.parse(form.elements[name].value); if (value && typeof value === 'object' && !Array.isArray(value)) return value; } catch {} throw new Error('Enter a JSON object'); };
const date = value => value ? new Date(value).toLocaleString() : 'Unavailable';
const bytes = value => Number.isFinite(value) ? `${(value / 1024 ** 3).toFixed(1)} GB` : 'Unavailable';
const values = form => Object.fromEntries(new FormData(form));
function toast(message) { $('#toast').textContent = message; $('#toast').hidden = false; }
function dialog(title, body) {
  $('#dialog').innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${esc(title)}</h2>${button('Close', 'close-dialog')}</div><div class="dialog-body">${body}</div>`;
  if (!$('#dialog').open) $('#dialog').showModal();
}
async function api(path, body, download = false) {
  const response = await fetch(path === 'claim' ? '/webman/3rdparty/FrameleafManager/setup.cgi' : `manager-api/${path}`, {
    method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json', 'X-CSRF-Token': state.csrf,
      ...(path === 'claim' ? { 'X-SYNO-TOKEN': window.parent._S?.('SynoToken') || '' } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    if (response.status === 401 && state.authenticated) { state.authenticated = false; state.csrf = ''; await boot(); }
    const err = new Error(error.code ? error.code.replaceAll('_', ' ') : `Manager request failed (${response.status})`);
    err.status = response.status; err.code = error.code || '';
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
function operations() {
  return table(['Operation', 'Started', 'State', 'Current step', 'Actions'], (state.dashboard.operations || []).map(op => [esc(op.kind), esc(date(op.createdAt)), esc(op.state), esc(op.error || op.step || 'Complete'), ['failed', 'interrupted'].includes(op.state) ? `${button('Retry', `resume:${op.id}`)} ${button('Review cancellation', `cancel:${op.id}`)}` : '']));
}
function existingServerPanel() {
  if (!state.existingServers.length) return '';
  const rows = state.existingServers.map(s => [esc(`${s.project || s.id.slice(0, 12)} · ${s.version}`), esc(`${s.summary?.assets ?? 0} items · ${s.summary?.users ?? 0} users · ${s.summary?.albums ?? 0} albums`), esc(s.port ? `Port ${s.port}` : 'Default'), button('Add to Manager', `setup:adopt:${s.id}`, true)]);
  return panel('Existing Frameleaf server detected', `<p>An unmanaged Frameleaf Docker server is running on this NAS. Add it to Manager to enable updates, recovery points and monitoring while keeping your photos and original database files untouched.</p><div class="space-top">${table(['Server', 'Library', 'Port', 'Action'], rows)}</div>`);
}
async function render() {
  const d = state.dashboard, install = d.installation;
  $('#nav').innerHTML = pages.map(page => `<button class="nav-item ${state.page === page ? 'active' : ''}" data-action="page:${page}" ${state.page === page ? 'aria-current="page"' : ''}>${esc(page)}</button>`).join('');
  let body = '';
  if (state.page === 'Overview') {
    body = panel(install?.name || 'Frameleaf library', install ? `<dl class="kv"><dt>Release</dt><dd>${esc(install.release)}</dd><dt>Photos and videos</dt><dd>${esc(d.summary?.assets ?? 'Unavailable')}</dd><dt>Albums</dt><dd>${esc(d.summary?.albums ?? 'Unavailable')}</dd><dt>Users</dt><dd>${esc(d.summary?.users ?? 'Unavailable')}</dd></dl><div class="actions space-top">${button('Open library', 'open-library', true, !d.appUrl)}${button('Library setup', 'page:Library setup')}${button('Refresh', 'refresh')}</div>` : `<p>Create a new library, add an existing Docker Frameleaf server, import an Immich library, or restore an encrypted database backup.</p><div class="space-top">${button('Library setup', 'page:Library setup', true)}</div>`);
    if (!install) body = existingServerPanel() + body;
    if (d.librarySetup && !d.onboardingFinished) body += notice('Library preparation', `Current phase: ${d.librarySetup.phase || 'Unavailable'}. Setup finishes only when the server confirms readiness.`);
    body += panel('Processing', `<p><strong>${esc(processor(d.host?.acceleration))}</strong></p><p class="small muted">${hasGpu(d.host?.acceleration) ? 'Detected on this server.' : 'No supported graphics card detected.'}${install?.ml ? (hasGpu(d.host?.acceleration) ? ' Machine learning uses it.' : ' Machine learning runs on the CPU.') : ''}</p>`);
    const others = (d.installations || []).filter(item => !item.current);
    if (others.length) body += panel('Other libraries on this server', table(['Library', 'Status', 'Open', 'Manager'], others.map(item => [esc(item.name), item.running ? 'Running' : 'Stopped', item.appPort ? link(localLink(state.dashboard.appUrl, item.appPort), `Port ${item.appPort}`) : 'Unavailable', link(localLink(item.managerUrl), 'Open Manager')])));
    body += panel('Recent activity', operations());
  }
  if (state.page === 'Library setup') {
    if (install) {
      const setup = d.librarySetup;
      body = panel('Your library', `<p>Open the library to complete its administrator and processing setup. Follow the native app's server-link flow.</p><div class="actions space-top">${button('Open library', 'open-library', true, !d.appUrl)}${button('Refresh preparation', 'retry-setup')}${button('Finish setup', 'finish-setup', true, !setup?.canFinish)}${d.onboardingFinished ? '' : button('Skip setup', 'skip-setup')}</div>`) + notice('Library preparation', `Current phase: ${setup?.phase || 'Unavailable'}`);
      body += panel('Your details', `<form data-form="profile">${field('First name', 'firstName', d.profile?.firstName, 'text', 'required maxlength="80"')}${field('Last name', 'lastName', d.profile?.lastName, 'text', 'maxlength="80"')}${field('Email', 'email', d.profile?.email, 'email', 'required')}${select('Frameleaf account', 'account', [['local', 'Keep these details locally'], ['existing', 'I have a Frameleaf account'], ['create', 'Create a Frameleaf account']])}<button class="btn primary" type="submit">Save details</button></form>`);
    } else {
      const releases = await api('releases');
      body = existingServerPanel() + panel('Set up your library', `<div class="actions">${button('Create a new library', 'setup:install', true)}${state.existingServers.length ? button('Add existing Frameleaf server', 'setup:adopt') : ''}${button('Import an Immich library', 'setup:import')}${button('Restore a database backup', 'page:Database backups')}${button('Import settings', 'source-list')}</div><p class="small muted space-top">Before importing, review or adjust the server settings Manager copies from your Immich installation.</p>`) + notice('Available releases', releases.length ? releases.map(r => r.tag).join(', ') : 'No authenticated application releases are currently offered. Setup requires an eligible release.');
    }
  }
  if (state.page === 'Services') body = panel('Managed services', `<div class="toolbar">${button('Start', 'control:start', false, !install)}${button('Stop', 'control:stop', false, !install)}${button('Restart', 'control:restart', false, !install)}${button('Refresh', 'refresh')}${button('Container settings', 'containers', false, !install)}${button('Check connections', 'diagnostics', false, !install)}${button('Download report', 'diagnostics-report', false, !install)}</div>${table(['Service', 'Status', 'Health', 'Log'], (d.services || []).map(service => [esc(service.service), service.running ? 'Running' : 'Stopped', esc(service.health === 'unknown' ? 'Not verified' : service.health), button('View log', `logs:${service.id}`)]))}`);
  if (state.page === 'Storage') {
    const disks = await api('storage');
    body = panel('Mounted folders', table(['Host folder', 'Total', 'Available'], disks.map(disk => [esc(disk.path), bytes(disk.totalBytes), bytes(disk.availableBytes)]))) + notice('Database storage', install ? `Current PostgreSQL directory: ${install.databasePath}. Earlier directories remain available for recovery.` : `Detected database parent: ${d.databaseStorage?.suggestedPath || 'Unavailable'}`) + notice('Media locations', install ? install.mounts.map(m => `${m.source} → ${m.target}${m.readOnly ? ' (read only)' : ''}`).join('\n') : (d.storageRoots || []).join('\n'));
  }
  if (state.page === 'Database backups') {
    const status = await api('backup-status');
    body = notice('Database-only backups', 'Encrypted checkpoints include the database and recovery configuration. Photos, videos and external libraries are excluded. Keep original media locations available.') + panel('Backup repository', `<p>${status.unlocked ? 'Unlocked' : 'Locked or not configured'}</p><div class="actions space-top">${button('Create backup', 'control:backup', true, !install)}${button('Unlock with recovery key', 'unlock')}${button('Export recovery key', 'download:backup-key')}</div>`);
    if (status.unlocked) {
      const snapshots = await api('backups');
      body += panel('Canonical checkpoints', table(['Checkpoint', 'Created', 'Restore'], snapshots.map(snapshot => [esc(snapshot.id.slice(0, 12)), esc(date(snapshot.time)), button('Review restore', `restore:${snapshot.id}`)])));
    }
  }
  if (state.page === 'Updates') {
    const releases = await api('releases');
    const auto = d.autoUpdate !== false;
    const rollback = d.rollback?.available ? panel('Go back to previous release', `<p>Previous release: ${esc(d.rollback.previous)}. Available until ${esc(date(d.rollback.until))}.</p><div class="actions space-top">${button('Review rollback', 'review-rollback')}</div>`) : '';
    body = notice('Current release', install?.release || 'No library installed') + panel('Automatic updates', `<p>${auto ? 'Automatic updates are enabled.' : 'Automatic updates are disabled.'}</p><div class="actions space-top">${button(auto ? 'Disable automatic updates' : 'Enable automatic updates', `auto-update:${auto ? 'false' : 'true'}`, false, !install)}</div>`) + rollback + panel('Eligible releases', releases.length ? table(['Release', 'Published', 'Action'], releases.map(release => [esc(release.tag), esc(date(release.publishedAt)), button('Review update', `update:${release.tag}`, false, !install || install.release === release.tag)])) : '<p>No eligible application releases are currently offered.</p>');
  }
  if (state.page === 'Activity') body = panel('Operation history', operations());
  if (state.page === 'Settings') body = panel('Manager administrator', `<p>${esc(d.administrator?.name)}</p><div class="actions space-top">${button('Change administrator', 'administrator')}${button('Sign out', 'logout')}</div>`) + panel('Access', `<dl class="kv"><dt>Manager HTTPS</dt><dd>${esc(d.managerOrigin)}</dd><dt>Host</dt><dd>${esc(d.host?.name)}</dd><dt>Database backups</dt><dd>${esc(d.backupRoot)}</dd></dl>`) + panel('Recovery', `${button('Export protected configuration', 'download:export')}`);
  $('#content').innerHTML = `<div class="page-head"><h1>${esc(state.page)}</h1></div>${body}`;
}
async function setup(kind, preselectedId = '') {
  const releases = await api('releases');
  if (!releases.length) throw new Error('No eligible application release is available');
  const d = state.dashboard;
  const discovered = kind === 'import' || kind === 'adopt' ? await api('sources') : null;
  if (kind === 'import' && !discovered.sources.length) throw new Error('No supported Immich source was found');
  if (kind === 'adopt') {
    const servers = discovered.existingServers || [];
    state.existingServers = servers;
    if (!servers.length) throw new Error('No existing unmanaged Frameleaf server was found');
    const chosen = servers.find(s => s.id === preselectedId) || servers[0];
    const matching = releases.find(r => r.tag === `frameleaf-${chosen.version}`);
    const orderedReleases = matching ? [matching, ...releases.filter(r => r.tag !== matching.tag)] : releases;
    const mlDefault = typeof chosen.ml === 'boolean' ? chosen.ml : hasGpu(d.host?.acceleration);
    dialog('Add existing Frameleaf server', `<form data-form="review" data-kind="adopt">${field('Library name', 'name', chosen.project || 'My library', 'text', 'required maxlength="120"')}${select('Release', 'tag', orderedReleases.map(r => [r.tag, r.tag]))}${select('Existing Frameleaf server', 'sourceId', servers.map(s => [s.id, `${s.project || s.id.slice(0, 12)} · ${s.version}`]))}${field('Database parent folder', 'databaseRoot', d.databaseStorage?.suggestedPath, 'text', 'required')}${field('Library web port', 'port', String(chosen.port ?? d.suggestedPort ?? 2283), 'number', 'required min="1024" max="65535"')}${select('Machine learning', 'ml', mlDefault ? [['true', 'Enabled'], ['false', 'Disabled']] : [['false', 'Disabled'], ['true', 'Enabled']])}<p class="small muted">Processing: ${esc(processor(d.host?.acceleration))}</p>${notice('Preserve original storage', 'Manager stops the unmanaged containers without deleting them, copies the database into managed PostgreSQL storage, creates an encrypted recovery point, and keeps your media folders in place.')}<button class="btn primary" type="submit">Review takeover</button></form>`);
    if (preselectedId && $('#sourceId')) $('#sourceId').value = chosen.id;
    return;
  }
  dialog(kind === 'import' ? 'Import an Immich library' : 'Create a new library', `<form data-form="review" data-kind="${kind}">${field('Library name', 'name', 'My library', 'text', 'required maxlength="120"')}${select('Release', 'tag', releases.map(r => [r.tag, r.tag]))}${kind === 'import' ? select('Source installation', 'sourceId', discovered.sources.map(s => [s.id, `${s.project || s.id.slice(0, 12)} · ${s.version}`])) : select('Media folder', 'mediaPath', d.storageRoots.map(path => [path, path]))}${field('Database parent folder', 'databaseRoot', d.databaseStorage?.suggestedPath, 'text', 'required')}${field('Library web port', 'port', String(d.suggestedPort ?? 2283), 'number', 'required min="1024" max="65535"')}${select('Machine learning', 'ml', hasGpu(d.host?.acceleration) ? [['true', 'Enabled'], ['false', 'Disabled']] : [['false', 'Disabled'], ['true', 'Enabled']])}<p class="small muted">Processing: ${esc(processor(d.host?.acceleration))}</p>${notice('Preserve original storage', 'Manager creates a fresh PostgreSQL 19 directory. Imported media stays in place. The review checks the source, release, disk paths, backup and service cutover before installation.')}<button class="btn primary" type="submit">Review installation</button></form>`);
}
function sourceSettings(id, result) {
  const attention = result.source?.unsupportedSettings || [];
  dialog('Import settings', `<form data-form="source-settings" data-source="${esc(id)}">${attention.length ? notice('Needs attention', `Frameleaf can't use these settings as they are: ${attention.join(', ')}. Adjust or remove them before importing.`) : ''}${textarea('Server settings (JSON)', 'settings', JSON.stringify(result.settings ?? {}, null, 2))}<p class="small muted">Masked values stay unchanged unless you replace them. These edits apply only to this import.</p><div class="actions space-top"><button class="btn primary" type="submit">Save for this import</button>${button('Use Immich settings', `source-reset:${id}`)}</div></form>`);
}
function reviewed(title, review, action, choices) {
  if (review.ready === false) {
    const problems = (review.checks || []).filter(c => c.status !== 'ok');
    const rows = problems.map(c => [esc(c.id), esc(c.status), esc((c.code || '').replaceAll('_', ' ') + (c.detail ? `: ${c.detail}` : ''))]);
    dialog(`${title} · Checks need attention`, `${notice('Pre-flight checks blocked continuation', 'Fix the items below before continuing. Nothing has been changed.')}<div class="space-top">${table(['Check', 'Status', 'Detail'], rows.length ? rows : [['server', 'problem', 'Check failed']])}</div>`);
    return;
  }
  const details = { release: review.tag || review.to || review.release, expires: review.expires, choices,
    port: review.port, ml: review.ml, databaseStorage: review.databaseStorage, source: review.source,
    mounts: review.mounts, backup: review.backup, downtime: review.downtime, recovery: review.recovery,
    mediaIncluded: review.mediaIncluded, replacesInstallation: review.replacesInstallation };
  dialog(title, `<pre class="review-json">${esc(JSON.stringify(details, null, 2))}</pre>${notice('Recovery scope', 'A database checkpoint excludes original media. Preserve the existing media and original database. Read the review before continuing.')}<label class="row"><input id="review-confirm" type="checkbox">I have reviewed storage, downtime and recovery.</label><div class="actions space-top">${button('Confirm and continue', `apply:${action}:${review.id}`, true, true)}</div>`);
  state.requestKey = crypto.randomUUID();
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
  if (value === 'logout') { await api('logout', {}); state.csrf = ''; state.authenticated = false; state.dashboard = null; state.existingServers = []; await boot(); return; }
  if (value.startsWith('setup:')) {
    const rest = value.slice(6), colon = rest.indexOf(':');
    await setup(colon === -1 ? rest : rest.slice(0, colon), colon === -1 ? '' : rest.slice(colon + 1)); return;
  }
  if (value.startsWith('control:')) {
    const control = value.slice(8);
    dialog(`${control[0].toUpperCase()}${control.slice(1)} library services?`, `<p>${control === 'backup' ? 'Create an encrypted database-only checkpoint.' : 'This changes the managed library services. Manager stays available.'}</p><div class="space-top">${button('Confirm', `run-control:${control}`, true)}</div>`);
    state.requestKey = crypto.randomUUID(); return;
  }
  if (value.startsWith('run-control:')) { await api('control', { action: value.slice(12), key: state.requestKey }); $('#dialog').close(); await refresh(); return; }
  if (value === 'diagnostics') {
    const { checks } = await api('diagnostics', {});
    dialog('Connection checks', table(['Check', 'Status', 'Detail'], (checks || []).map(c => [esc(c.name), c.ok === true ? 'OK' : c.ok === false ? 'Problem' : 'Note', esc(c.detail)]))); return;
  }
  if (value === 'diagnostics-report') {
    const blob = await api('diagnostics-report', {}, true);
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = `frameleaf-troubleshooting-${new Date().toISOString().slice(0, 10)}.txt`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000); toast('Troubleshooting report downloaded.'); return;
  }
  if (value.startsWith('auto-update:')) { await api('auto-update', { enabled: value.slice(12) === 'true' }); await refresh(); toast('Automatic update preference saved.'); return; }
  if (value === 'review-rollback') { reviewed('Review rollback', await api('review-rollback', {}), 'rollback'); return; }
  if (value.startsWith('logs:')) { const logs = await api('logs', { id: value.slice(5) }); dialog('Service log', `<pre class="log">${esc(logs.logs)}</pre>`); return; }
  if (value.startsWith('resume:')) { await api('resume', { id: value.slice(7) }); await refresh(); return; }
  if (value.startsWith('cancel:')) { dialog('Review cancellation', `<p>Manager will determine whether cancellation is safe. Once replacement software may have written media, manual recovery can be required.</p><div class="space-top">${button('Request cancellation', `recover:${value.slice(7)}`, true)}</div>`); return; }
  if (value.startsWith('recover:')) { await api('recover', { id: value.slice(8) }); $('#dialog').close(); await refresh(); return; }
  if (value === 'unlock') { dialog('Unlock database backups', `<form data-form="unlock">${field('Recovery key', 'key', '', 'password', 'required maxlength="128" autocomplete="off"')}<button class="btn primary" type="submit">Unlock</button></form>`); return; }
  if (value.startsWith('restore:')) { dialog('Review database restore', `<form data-form="restore-review" data-snapshot="${esc(value.slice(8))}">${field('Database parent folder', 'databaseRoot', state.dashboard.databaseStorage?.suggestedPath, 'text', 'required')}${notice('Fresh database target', 'A restore allocates a new PostgreSQL directory, preserves earlier targets, and requires the original media locations.')}<button class="btn primary" type="submit">Review restore</button></form>`); return; }
  if (value.startsWith('update:')) { reviewed('Review release update', await api('review-update', { tag: value.slice(7) }), 'update'); return; }
  if (value.startsWith('apply:')) {
    if (!$('#review-confirm')?.checked) throw new Error('Review confirmation is required');
    const rest = value.slice(6), colon = rest.indexOf(':');
    const operation = rest.slice(0, colon), id = rest.slice(colon + 1);
    await api(operation, { [operation === 'install' ? 'reviewId' : 'id']: id, key: state.requestKey });
    $('#dialog').close(); state.page = 'Activity'; await refresh(); return;
  }
  if (value.startsWith('download:')) { dialog('Confirm protected export', `<form data-form="download" data-path="${esc(value.slice(9))}">${field('Current Manager password', 'password', '', 'password', 'required autocomplete="current-password"')}${notice('Keep the export private', 'Recovery configuration and keys contain secrets. Save them to a secure location.')}<button class="btn primary" type="submit">Download</button></form>`); return; }
  if (value === 'administrator') { dialog('Change Manager administrator', `<form data-form="administrator">${field('Administrator name', 'name', state.dashboard.administrator?.name, 'text', 'required maxlength="120"')}${field('Current password', 'password', '', 'password', 'required autocomplete="current-password"')}${field('New password (optional)', 'newPassword', '', 'password', 'minlength="14" autocomplete="new-password"')}<p>Changing credentials revokes existing sessions.</p><button class="btn primary" type="submit">Save administrator</button></form>`); return; }
  if (value === 'source-list') {
    const discovered = await api('sources');
    if (!discovered.sources.length) throw new Error('No supported Immich source was found');
    dialog('Import settings', table(['Installation', 'Needs attention', ''], discovered.sources.map(s => [esc(`${s.project || s.id.slice(0, 12)} · ${s.version}`), esc((s.unsupportedSettings || []).join(', ') || 'None'), button('Edit settings', `source-settings:${s.id}`)]))); return;
  }
  if (value.startsWith('source-settings:')) { sourceSettings(value.slice(16), await api('source-settings', { sourceId: value.slice(16) })); return; }
  if (value.startsWith('source-reset:')) { sourceSettings(value.slice(13), await api('source-settings', { sourceId: value.slice(13), settings: null })); toast('Using the settings from your Immich installation.'); return; }
  if (value === 'containers') {
    const { services } = await api('container-settings');
    dialog('Container settings', `<form data-form="containers"><p>Extra environment, folders, memory and CPU limits per service: <code>frameleaf-server</code>, <code>frameleaf-machine-learning</code> and <code>database</code>. Manager keeps its own folders and database settings.</p>${textarea('Settings (JSON)', 'services', JSON.stringify(services ?? {}, null, 2))}<button class="btn primary" type="submit">Apply settings</button></form>`);
    state.requestKey = crypto.randomUUID(); return;
  }
  if (value === 'retry-setup') { await api('retry-setup', {}); await refresh(); return; }
  if (value === 'finish-setup') { await api('finish-setup', {}); await refresh(); return; }
  if (value === 'skip-setup') { await api('skip-setup', {}); await refresh(); toast('Library setup skipped.'); return; }
}
async function submit(form) {
  const input = values(form), kind = form.dataset.form;
  if (kind === 'claim' || kind === 'login') { const result = await api(kind, input); form.reset(); state.csrf = result.csrf; await refresh(); return; }
  if (kind === 'review') {
    const choices = { ...input, kind: form.dataset.kind, port: Number(input.port), ml: input.ml === 'true', lifecycle: 'docker-only' };
    const review = await api('review', choices);
    reviewed(form.dataset.kind === 'adopt' ? 'Review takeover' : 'Review installation', review, 'install', choices); return;
  }
  if (kind === 'restore-review') { reviewed('Review database restore', await api('review-restore', { snapshot: form.dataset.snapshot, databaseRoot: input.databaseRoot }), 'restore'); return; }
  if (kind === 'source-settings') { sourceSettings(form.dataset.source, await api('source-settings', { sourceId: form.dataset.source, settings: json(form, 'settings') })); toast('Settings saved for this import.'); return; }
  if (kind === 'containers') { await api('container-settings', { services: json(form, 'services'), key: state.requestKey }); $('#dialog').close(); state.page = 'Activity'; await refresh(); return; }
  if (kind === 'unlock') { await api('unlock-backups', input); form.reset(); $('#dialog').close(); await render(); return; }
  if (kind === 'administrator') { if (!input.newPassword) delete input.newPassword; const result = await api('administrator', input); form.reset(); state.csrf = result.csrf; $('#dialog').close(); await refresh(); return; }
  if (kind === 'profile') {
    await api('profile', input); toast('Details saved locally.');
    if (input.account !== 'local') dialog('Frameleaf account', '<p>Your details are saved locally. Complete the account flow on Frameleaf Cloud.</p><a href="https://frameleaf.cloud" target="_blank" rel="noopener noreferrer">Open Frameleaf Cloud</a>');
    await refresh(false); return;
  }
  if (kind === 'download') {
    const blob = await api(form.dataset.path, input, true); form.reset();
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = form.dataset.path === 'export' ? 'frameleaf-manager-recovery.json' : 'frameleaf-manager-recovery-key.txt'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000); $('#dialog').close();
  }
}
async function run(work, control) {
  if (state.busy) return;
  state.busy = true; if (control) control.disabled = true; $('#toast').hidden = true;
  try { await work(); } catch (error) { toast(error.message); }
  finally { state.busy = false; if (control?.isConnected) control.disabled = control.dataset.action?.startsWith('apply:') && !$('#review-confirm')?.checked; }
}
document.addEventListener('click', event => {
  const control = event.target.closest('[data-action]');
  if (control) void run(() => action(control.dataset.action), control);
});
document.addEventListener('submit', event => { if (event.target.dataset.form) { event.preventDefault(); void run(() => submit(event.target), event.target.querySelector('[type=submit]')); } });
document.addEventListener('change', event => { if (event.target.id === 'review-confirm') $('#dialog [data-action^="apply:"]').disabled = !event.target.checked; });
// Poll only the local operation journal, and preserve forms, selections and open reviews.
setInterval(() => {
  if (state.authenticated && !state.busy && !state.polling && !document.hidden && !$('#dialog').open && (state.dashboard.operations || []).some(op => op.state === 'running')) {
    state.polling = true;
    void refresh(['Overview', 'Services', 'Activity'].includes(state.page)).catch(() => {}).finally(() => { state.polling = false; });
  }
}, 10_000);
void boot();
