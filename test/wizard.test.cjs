const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const WIZARD_DIR = path.join(ROOT, 'packaging/synology/WIZARD_UIFILES');
const INSTALL_SCRIPT = path.join(WIZARD_DIR, 'install_uifile.sh');
const UPGRADE_SCRIPT = path.join(WIZARD_DIR, 'upgrade_uifile.sh');
const UNINSTALL_FILE = path.join(WIZARD_DIR, 'uninstall_uifile');
const POSTUNINST_SCRIPT = path.join(ROOT, 'packaging/synology/scripts/postuninst');

function collectSubitems(steps) {
  const byKey = new Map();
  assert.ok(Array.isArray(steps) && steps.length >= 1, 'Wizard output must be a non-empty JSON array');
  for (const step of steps) {
    assert.equal(typeof step.step_title, 'string');
    assert.ok(Array.isArray(step.items));
    for (const item of step.items) {
      assert.ok(Array.isArray(item.subitems));
      for (const sub of item.subitems) {
        assert.equal(typeof sub.key, 'string');
        assert.ok(!byKey.has(sub.key), `Duplicate wizard key: ${sub.key}`);
        byKey.set(sub.key, sub);
      }
    }
  }
  return byKey;
}

function parseDsmRegex(expr) {
  assert.equal(typeof expr, 'string');
  assert.ok(expr.startsWith('/') && expr.endsWith('/') && expr.length >= 2, `Invalid DSM regex literal: ${expr}`);
  return new RegExp(expr.slice(1, -1));
}

function assertStandardValidators(byKey) {
  const expectedKeys = [
    'wizard_state',
    'wizard_media',
    'wizard_databases',
    'wizard_backups',
    'wizard_hostname',
    'wizard_additional_hosts',
    'wizard_dsm_port',
    'wizard_manager_port',
    'wizard_library_port',
  ];
  for (const key of expectedKeys) {
    assert.ok(byKey.has(key), `Missing wizard key: ${key}`);
    const sub = byKey.get(key);
    assert.ok(sub.validator && sub.validator.regex, `Missing regex validator on ${key}`);
    assert.equal(typeof sub.validator.regex.errorText, 'string');
    assert.ok(sub.validator.regex.errorText.length > 0);
  }

  for (const folderKey of ['wizard_state', 'wizard_media', 'wizard_databases', 'wizard_backups']) {
    const sub = byKey.get(folderKey);
    assert.equal(sub.validator.allowBlank, false);
    const re = parseDsmRegex(sub.validator.regex.expr);
    assert.equal(re.test('/volume1/frameleaf/manager'), true);
    assert.equal(re.test('/volume12/data_1/sub-dir.v2'), true);
    assert.equal(re.test('/volume1/with space'), false);
    assert.equal(re.test('/etc/passwd'), false);
  }

  const hostSub = byKey.get('wizard_hostname');
  assert.equal(hostSub.validator.allowBlank, false);
  const hostRe = parseDsmRegex(hostSub.validator.regex.expr);
  assert.equal(hostRe.test('nas.example.com'), true);
  assert.equal(hostRe.test('192.168.1.50'), true);
  assert.equal(hostRe.test('https://nas.example.com'), false);
  assert.equal(hostRe.test('nas.example.com:5001'), false);

  const addHostsSub = byKey.get('wizard_additional_hosts');
  assert.equal(addHostsSub.validator.allowBlank, true);
  const addHostsRe = parseDsmRegex(addHostsSub.validator.regex.expr);
  assert.equal(addHostsRe.test(''), true);
  assert.equal(addHostsRe.test('nas.local, 100.64.0.10, home.example.com'), true);
  assert.equal(addHostsRe.test('https://bad.example.com'), false);

  const dsmPortSub = byKey.get('wizard_dsm_port');
  assert.equal(dsmPortSub.validator.allowBlank, false);
  const dsmPortRe = parseDsmRegex(dsmPortSub.validator.regex.expr);
  assert.equal(dsmPortRe.test('443'), true);
  assert.equal(dsmPortRe.test('5001'), true);
  assert.equal(dsmPortRe.test('05001'), false);
  assert.equal(dsmPortRe.test('abc'), false);

  const mgrPortSub = byKey.get('wizard_manager_port');
  assert.equal(mgrPortSub.validator.allowBlank, false);
  const mgrPortRe = parseDsmRegex(mgrPortSub.validator.regex.expr);
  assert.equal(mgrPortRe.test('9443'), true);
  assert.equal(mgrPortRe.test('80'), false);
  assert.equal(mgrPortRe.test('09443'), false);

  const libPortSub = byKey.get('wizard_library_port');
  assert.equal(libPortSub.validator.allowBlank, false);
  const libPortRe = parseDsmRegex(libPortSub.validator.regex.expr);
  assert.equal(libPortRe.test('2283'), true);
  assert.equal(libPortRe.test('2290'), true);
  assert.equal(libPortRe.test('80'), false);
  assert.equal(libPortRe.test('02283'), false);
  assert.equal(libPortRe.test('abc'), false);
}

test('wizard files and postuninst have expected layout and file modes', () => {
  assert.equal(fs.existsSync(path.join(WIZARD_DIR, 'install_uifile')), false, 'Legacy static install_uifile must be removed');
  for (const executable of [INSTALL_SCRIPT, UPGRADE_SCRIPT, POSTUNINST_SCRIPT]) {
    const mode = fs.statSync(executable).mode & 0o777;
    assert.equal(mode & 0o111, 0o111, `Expected executable mode on ${executable}`);
  }
  const uninstallMode = fs.statSync(UNINSTALL_FILE).mode & 0o777;
  assert.equal(uninstallMode & 0o111, 0, 'uninstall_uifile should be static non-executable JSON');
});

test('install_uifile.sh writes valid JSON to SYNOPKG_TEMP_LOGFILE with auto-detected volume, hostname, and HTTPS port', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frameleaf-wizard-install-'));
  try {
    const volRoot = path.join(dir, 'volumes');
    fs.mkdirSync(volRoot);
    // Symlinked volume1 must be ignored; volume2 must win over volume10.
    const realTarget = path.join(dir, 'symlink-target');
    fs.mkdirSync(realTarget);
    fs.symlinkSync(realTarget, path.join(volRoot, 'volume1'));
    fs.mkdirSync(path.join(volRoot, 'volume10'));
    fs.mkdirSync(path.join(volRoot, 'volume2'));

    const synoinfo = path.join(dir, 'synoinfo.conf');
    fs.writeFileSync(
      synoinfo,
      [
        'upnpmodelname="DS923+"',
        'server_name="Photo-NAS.Home"',
        'admin_port_https="5443"',
        '',
      ].join('\n'),
    );

    const outFile = path.join(dir, 'wizard.json');
    const res = spawnSync(INSTALL_SCRIPT, [], {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        SYNOPKG_TEMP_LOGFILE: outFile,
        FRAMELEAF_VOLUME_ROOT: volRoot,
        FRAMELEAF_SYNOINFO_FILE: synoinfo,
      },
    });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stdout, '');

    const steps = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    assert.equal(steps.length, 2);
    assert.equal(steps[0].step_title, 'Storage folders');
    assert.equal(steps[1].step_title, 'DSM connection');

    const byKey = collectSubitems(steps);
    assert.equal(byKey.size, 10);
    assertStandardValidators(byKey);

    assert.equal(byKey.get('wizard_primary_volume').defaultValue, '/volume2');
    assert.deepEqual(byKey.get('wizard_primary_volume').store.data, [
      ['/volume2', '/volume2'],
      ['/volume10', '/volume10'],
    ]);
    assert.equal(byKey.get('wizard_state').defaultValue, '/volume2/frameleaf/manager');
    assert.equal(byKey.get('wizard_media').defaultValue, '/volume2/frameleaf/media');
    assert.equal(byKey.get('wizard_databases').defaultValue, '/volume2/frameleaf/databases');
    assert.equal(byKey.get('wizard_backups').defaultValue, '/volume2/frameleaf/backups');
    assert.equal(byKey.get('wizard_hostname').defaultValue, 'photo-nas.home');
    assert.equal(byKey.get('wizard_additional_hosts').defaultValue, '');
    assert.equal(byKey.get('wizard_dsm_port').defaultValue, '5443');
    assert.equal(byKey.get('wizard_manager_port').defaultValue, '9443');
    assert.equal(byKey.get('wizard_library_port').defaultValue, '2283');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('install_uifile.sh falls back cleanly when synoinfo.conf and volumes are missing, and supports stdout fallback', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frameleaf-wizard-fallback-'));
  try {
    const emptyVolRoot = path.join(dir, 'empty-volumes');
    fs.mkdirSync(emptyVolRoot);
    const missingSynoinfo = path.join(dir, 'does-not-exist.conf');

    const res = spawnSync(INSTALL_SCRIPT, [], {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        FRAMELEAF_VOLUME_ROOT: emptyVolRoot,
        FRAMELEAF_SYNOINFO_FILE: missingSynoinfo,
      },
    });
    assert.equal(res.status, 0, res.stderr);

    const steps = JSON.parse(res.stdout);
    const byKey = collectSubitems(steps);
    assertStandardValidators(byKey);

    assert.equal(byKey.get('wizard_primary_volume').defaultValue, '/volume1');
    assert.deepEqual(byKey.get('wizard_primary_volume').store.data, [
      ['/volume1', '/volume1'],
    ]);
    assert.equal(byKey.get('wizard_state').defaultValue, '/volume1/frameleaf/manager');
    assert.equal(byKey.get('wizard_media').defaultValue, '/volume1/frameleaf/media');
    assert.equal(byKey.get('wizard_databases').defaultValue, '/volume1/frameleaf/databases');
    assert.equal(byKey.get('wizard_backups').defaultValue, '/volume1/frameleaf/backups');
    assert.equal(byKey.get('wizard_dsm_port').defaultValue, '5001');
    assert.equal(byKey.get('wizard_manager_port').defaultValue, '9443');
    assert.equal(byKey.get('wizard_library_port').defaultValue, '2283');
    assert.notEqual(byKey.get('wizard_hostname').defaultValue, 'localhost');
    assert.match(byKey.get('wizard_hostname').defaultValue, /^$|^[a-z0-9.-]{1,253}$/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('install_uifile.sh supports hostname/https_port fallback keys and rejects localhost and invalid ports', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frameleaf-wizard-reject-'));
  try {
    const emptyVolRoot = path.join(dir, 'vols');
    fs.mkdirSync(emptyVolRoot);

    // Case 1: localhost and out-of-range port rejected
    const synoinfoBad = path.join(dir, 'synoinfo-bad.conf');
    fs.writeFileSync(
      synoinfoBad,
      'server_name="LOCALHOST"\nadmin_port_https="70000"\n',
    );
    const outBad = path.join(dir, 'out-bad.json');
    let res = spawnSync(INSTALL_SCRIPT, [], {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        SYNOPKG_TEMP_LOGFILE: outBad,
        FRAMELEAF_VOLUME_ROOT: emptyVolRoot,
        FRAMELEAF_SYNOINFO_FILE: synoinfoBad,
      },
    });
    assert.equal(res.status, 0, res.stderr);
    let byKey = collectSubitems(JSON.parse(fs.readFileSync(outBad, 'utf8')));
    assert.equal(byKey.get('wizard_hostname').defaultValue, '');
    assert.equal(byKey.get('wizard_dsm_port').defaultValue, '5001');

    // Case 2: invalid characters in server_name rejected
    const synoinfoChars = path.join(dir, 'synoinfo-chars.conf');
    fs.writeFileSync(synoinfoChars, 'server_name="nas \\"bad\\" host"\nadmin_port_https="05001"\n');
    const outChars = path.join(dir, 'out-chars.json');
    res = spawnSync(INSTALL_SCRIPT, [], {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        SYNOPKG_TEMP_LOGFILE: outChars,
        FRAMELEAF_VOLUME_ROOT: emptyVolRoot,
        FRAMELEAF_SYNOINFO_FILE: synoinfoChars,
      },
    });
    assert.equal(res.status, 0, res.stderr);
    byKey = collectSubitems(JSON.parse(fs.readFileSync(outChars, 'utf8')));
    assert.equal(byKey.get('wizard_hostname').defaultValue, '');
    assert.equal(byKey.get('wizard_dsm_port').defaultValue, '5001');

    // Case 3: hostname + https_port fallback keys when server_name / admin_port_https absent
    const synoinfoAlt = path.join(dir, 'synoinfo-alt.conf');
    fs.writeFileSync(synoinfoAlt, 'server_name=""\nhostname=\'Archive-Box\'\nhttps_port="8443"\n');
    const outAlt = path.join(dir, 'out-alt.json');
    res = spawnSync(INSTALL_SCRIPT, [], {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        SYNOPKG_TEMP_LOGFILE: outAlt,
        FRAMELEAF_VOLUME_ROOT: emptyVolRoot,
        FRAMELEAF_SYNOINFO_FILE: synoinfoAlt,
      },
    });
    assert.equal(res.status, 0, res.stderr);
    byKey = collectSubitems(JSON.parse(fs.readFileSync(outAlt, 'utf8')));
    assert.equal(byKey.get('wizard_hostname').defaultValue, 'archive-box');
    assert.equal(byKey.get('wizard_dsm_port').defaultValue, '8443');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('install_uifile.sh detects multiple volumes in numeric order, ignores non-numeric and symlink entries, and emits combobox', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frameleaf-wizard-multivol-'));
  try {
    const volRoot = path.join(dir, 'volumes');
    fs.mkdirSync(volRoot);
    fs.mkdirSync(path.join(volRoot, 'volume10'));
    fs.mkdirSync(path.join(volRoot, 'volume2'));
    fs.mkdirSync(path.join(volRoot, 'volume1'));
    fs.mkdirSync(path.join(volRoot, 'volume1bak'));
    const symlinkTarget = path.join(dir, 'symlink-target');
    fs.mkdirSync(symlinkTarget);
    fs.symlinkSync(symlinkTarget, path.join(volRoot, 'volume3'));

    const missingSynoinfo = path.join(dir, 'missing-synoinfo.conf');
    const outFile = path.join(dir, 'wizard.json');
    const res = spawnSync(INSTALL_SCRIPT, [], {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        SYNOPKG_TEMP_LOGFILE: outFile,
        FRAMELEAF_VOLUME_ROOT: volRoot,
        FRAMELEAF_SYNOINFO_FILE: missingSynoinfo,
      },
    });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stdout, '');

    const steps = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    assert.equal(steps.length, 2);
    assert.equal(steps[0].step_title, 'Storage folders');
    assert.equal(steps[0].items.length, 2);

    const [comboItem, textItem] = steps[0].items;
    assert.equal(comboItem.type, 'combobox');
    assert.equal(textItem.type, 'textfield');
    assert.equal(comboItem.subitems.length, 1);

    const comboSub = comboItem.subitems[0];
    assert.equal(comboSub.key, 'wizard_primary_volume');
    assert.equal(comboSub.desc, 'Detected volumes');
    assert.equal(comboSub.defaultValue, '/volume1');
    assert.equal(comboSub.editable, false);
    assert.equal(comboSub.mode, 'local');
    assert.equal(comboSub.valueField, 'value');
    assert.equal(comboSub.displayField, 'text');
    assert.deepEqual(comboSub.store, {
      xtype: 'arraystore',
      fields: ['value', 'text'],
      data: [
        ['/volume1', '/volume1'],
        ['/volume2', '/volume2'],
        ['/volume10', '/volume10'],
      ],
    });

    const detectedVols = comboSub.store.data.map(([value]) => value);
    assert.deepEqual(detectedVols, ['/volume1', '/volume2', '/volume10']);

    assert.match(textItem.desc, /Detected volumes: \/volume1, \/volume2, \/volume10\./);
    assert.doesNotMatch(textItem.desc, /volume1bak/);
    assert.doesNotMatch(textItem.desc, /volume3/);
    assert.match(textItem.desc, /SSD\/NVMe/);

    const byKey = collectSubitems(steps);
    assert.equal(byKey.size, 10);
    assertStandardValidators(byKey);
    assert.equal(byKey.get('wizard_state').defaultValue, '/volume1/frameleaf/manager');
    assert.equal(byKey.get('wizard_media').defaultValue, '/volume1/frameleaf/media');
    assert.equal(byKey.get('wizard_databases').defaultValue, '/volume1/frameleaf/databases');
    assert.equal(byKey.get('wizard_backups').defaultValue, '/volume1/frameleaf/backups');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('upgrade_uifile.sh loads legacy 7-key, 8-key, and 9-key manager.env files accurately and escapes special characters', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frameleaf-wizard-upgrade-'));
  try {
    // Legacy 7-key manager.env
    const pkgvarLegacy = path.join(dir, 'legacy');
    fs.mkdirSync(pkgvarLegacy);
    fs.writeFileSync(
      path.join(pkgvarLegacy, 'manager.env'),
      [
        'STATE=/volume2/fl/state',
        'MEDIA=/volume2/fl/media',
        'DATABASES=/volume2/fl/db',
        'BACKUPS=/volume2/fl/bak',
        'HOSTNAME=legacy-nas.local',
        'DSM_PORT=5001',
        'MANAGER_PORT=9443',
      ].join('\n') + '\n',
    );
    const outLegacy = path.join(dir, 'upgrade-legacy.json');
    let res = spawnSync(UPGRADE_SCRIPT, [], {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        SYNOPKG_PKGVAR: pkgvarLegacy,
        SYNOPKG_TEMP_LOGFILE: outLegacy,
      },
    });
    assert.equal(res.status, 0, res.stderr);
    let steps = JSON.parse(fs.readFileSync(outLegacy, 'utf8'));
    assert.equal(steps[0].step_title, 'Upgrade Frameleaf Manager');
    let byKey = collectSubitems(steps);
    assertStandardValidators(byKey);
    assert.equal(byKey.get('wizard_reconfigure').defaultValue, false);
    assert.equal(byKey.get('wizard_state').defaultValue, '/volume2/fl/state');
    assert.equal(byKey.get('wizard_media').defaultValue, '/volume2/fl/media');
    assert.equal(byKey.get('wizard_databases').defaultValue, '/volume2/fl/db');
    assert.equal(byKey.get('wizard_backups').defaultValue, '/volume2/fl/bak');
    assert.equal(byKey.get('wizard_hostname').defaultValue, 'legacy-nas.local');
    assert.equal(byKey.get('wizard_additional_hosts').defaultValue, '');
    assert.equal(byKey.get('wizard_dsm_port').defaultValue, '5001');
    assert.equal(byKey.get('wizard_manager_port').defaultValue, '9443');
    assert.equal(byKey.get('wizard_library_port').defaultValue, '2283');

    // 8-key manager.env with ADDITIONAL_HOSTS (and stdout fallback when SYNOPKG_TEMP_LOGFILE is unset)
    const pkgvar8 = path.join(dir, 'v2');
    fs.mkdirSync(pkgvar8);
    fs.writeFileSync(
      path.join(pkgvar8, 'manager.env'),
      [
        'STATE=/volume3/frameleaf/manager',
        'MEDIA=/volume3/photos',
        'DATABASES=/volume3/frameleaf/databases',
        'BACKUPS=/volume3/frameleaf/backups',
        'HOSTNAME=nas.example.com',
        'ADDITIONAL_HOSTS=nas.local, 100.64.0.10, ddns.example.net',
        'DSM_PORT=5443',
        'MANAGER_PORT=10443',
      ].join('\n') + '\n',
    );
    res = spawnSync(UPGRADE_SCRIPT, [], {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        SYNOPKG_PKGVAR: pkgvar8,
      },
    });
    assert.equal(res.status, 0, res.stderr);
    steps = JSON.parse(res.stdout);
    byKey = collectSubitems(steps);
    assertStandardValidators(byKey);
    assert.equal(byKey.get('wizard_reconfigure').defaultValue, false);
    assert.equal(byKey.get('wizard_state').defaultValue, '/volume3/frameleaf/manager');
    assert.equal(byKey.get('wizard_media').defaultValue, '/volume3/photos');
    assert.equal(byKey.get('wizard_databases').defaultValue, '/volume3/frameleaf/databases');
    assert.equal(byKey.get('wizard_backups').defaultValue, '/volume3/frameleaf/backups');
    assert.equal(byKey.get('wizard_hostname').defaultValue, 'nas.example.com');
    assert.equal(byKey.get('wizard_additional_hosts').defaultValue, 'nas.local, 100.64.0.10, ddns.example.net');
    assert.equal(byKey.get('wizard_dsm_port').defaultValue, '5443');
    assert.equal(byKey.get('wizard_manager_port').defaultValue, '10443');
    assert.equal(byKey.get('wizard_library_port').defaultValue, '2283');

    // 9-key manager.env with custom LIBRARY_PORT=2290
    const pkgvar9 = path.join(dir, 'v3');
    fs.mkdirSync(pkgvar9);
    fs.writeFileSync(
      path.join(pkgvar9, 'manager.env'),
      [
        'STATE=/volume3/frameleaf/manager',
        'MEDIA=/volume3/photos',
        'DATABASES=/volume3/frameleaf/databases',
        'BACKUPS=/volume3/frameleaf/backups',
        'HOSTNAME=nas.example.com',
        'ADDITIONAL_HOSTS=nas.local, 100.64.0.10',
        'DSM_PORT=5443',
        'MANAGER_PORT=10443',
        'LIBRARY_PORT=2290',
      ].join('\n') + '\n',
    );
    res = spawnSync(UPGRADE_SCRIPT, [], {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        SYNOPKG_PKGVAR: pkgvar9,
      },
    });
    assert.equal(res.status, 0, res.stderr);
    steps = JSON.parse(res.stdout);
    byKey = collectSubitems(steps);
    assertStandardValidators(byKey);
    assert.equal(byKey.get('wizard_dsm_port').defaultValue, '5443');
    assert.equal(byKey.get('wizard_manager_port').defaultValue, '10443');
    assert.equal(byKey.get('wizard_library_port').defaultValue, '2290');

    // Symlinked manager.env must be ignored (safe fallback defaults)
    const pkgvarSymlink = path.join(dir, 'symlink-env');
    fs.mkdirSync(pkgvarSymlink);
    fs.symlinkSync(path.join(pkgvar8, 'manager.env'), path.join(pkgvarSymlink, 'manager.env'));
    res = spawnSync(UPGRADE_SCRIPT, [], {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        SYNOPKG_PKGVAR: pkgvarSymlink,
      },
    });
    assert.equal(res.status, 0, res.stderr);
    byKey = collectSubitems(JSON.parse(res.stdout));
    assert.equal(byKey.get('wizard_hostname').defaultValue, '');
    assert.equal(byKey.get('wizard_state').defaultValue, '/volume1/frameleaf/manager');
    assert.equal(byKey.get('wizard_library_port').defaultValue, '2283');

    // Values with quotes and backslashes must produce valid JSON
    const pkgvarEsc = path.join(dir, 'escape-env');
    fs.mkdirSync(pkgvarEsc);
    fs.writeFileSync(
      path.join(pkgvarEsc, 'manager.env'),
      'HOSTNAME=a"b\\c\nADDITIONAL_HOSTS="quoted",\\slash\\\n',
    );
    res = spawnSync(UPGRADE_SCRIPT, [], {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        SYNOPKG_PKGVAR: pkgvarEsc,
      },
    });
    assert.equal(res.status, 0, res.stderr);
    byKey = collectSubitems(JSON.parse(res.stdout));
    assert.equal(byKey.get('wizard_hostname').defaultValue, 'a"b\\c');
    assert.equal(byKey.get('wizard_additional_hosts').defaultValue, '"quoted",\\slash\\');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('uninstall_uifile is valid JSON with wizard_remove_appdata defaulting to false', () => {
  const steps = JSON.parse(fs.readFileSync(UNINSTALL_FILE, 'utf8'));
  const byKey = collectSubitems(steps);
  assert.ok(byKey.has('wizard_remove_appdata'));
  const sub = byKey.get('wizard_remove_appdata');
  assert.equal(sub.defaultValue, false);
  assert.match(sub.desc, /photos, databases, and backups remain untouched/i);

  const stepDesc = steps[0].items[0].desc;
  assert.match(stepDesc, /\/volumeN/);
  assert.match(stepDesc, /never deleted/i);
});

test('postuninst retains appdata unless wizard_remove_appdata=true, removes only owned files, and refuses symlinks', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frameleaf-postuninst-'));
  try {
    const pkgvar = path.join(dir, 'appdata');
    fs.mkdirSync(pkgvar);

    const ownedFiles = ['manager.env', 'manager.env.tmp', 'ca.crt', 'ca.crt.tmp', 'ca.key', 'ca.key.tmp'];
    for (const file of ownedFiles) {
      fs.writeFileSync(path.join(pkgvar, file), `data-${file}\n`);
    }
    const unrelatedFile = path.join(pkgvar, 'user-notes.txt');
    fs.writeFileSync(unrelatedFile, 'keep me\n');

    // 1. Unset wizard_remove_appdata -> retain everything
    let res = spawnSync(POSTUNINST_SCRIPT, [], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH, SYNOPKG_PKGVAR: pkgvar },
    });
    assert.equal(res.status, 0, res.stderr);
    for (const file of ownedFiles) {
      assert.equal(fs.existsSync(path.join(pkgvar, file)), true, `${file} should be retained when unset`);
    }
    assert.equal(fs.existsSync(unrelatedFile), true);

    // 2. wizard_remove_appdata=false -> retain everything
    res = spawnSync(POSTUNINST_SCRIPT, [], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH, SYNOPKG_PKGVAR: pkgvar, wizard_remove_appdata: 'false' },
    });
    assert.equal(res.status, 0, res.stderr);
    for (const file of ownedFiles) {
      assert.equal(fs.existsSync(path.join(pkgvar, file)), true, `${file} should be retained when false`);
    }
    assert.equal(fs.existsSync(unrelatedFile), true);

    // 3. Symlinked SYNOPKG_PKGVAR with wizard_remove_appdata=true -> refuse and retain target files
    const symlinkPkgvar = path.join(dir, 'appdata-link');
    fs.symlinkSync(pkgvar, symlinkPkgvar);
    res = spawnSync(POSTUNINST_SCRIPT, [], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH, SYNOPKG_PKGVAR: symlinkPkgvar, wizard_remove_appdata: 'true' },
    });
    assert.equal(res.status, 0, res.stderr);
    for (const file of ownedFiles) {
      assert.equal(fs.existsSync(path.join(pkgvar, file)), true, `${file} must not be deleted through symlinked SYNOPKG_PKGVAR`);
    }

    // 4. Symlinked owned file inside real SYNOPKG_PKGVAR -> symlink itself must not be removed
    const externalSecret = path.join(dir, 'external.env');
    fs.writeFileSync(externalSecret, 'outside\n');
    fs.unlinkSync(path.join(pkgvar, 'manager.env.tmp'));
    fs.symlinkSync(externalSecret, path.join(pkgvar, 'manager.env.tmp'));

    // 5. Real SYNOPKG_PKGVAR with wizard_remove_appdata=true -> remove ONLY regular owned files
    res = spawnSync(POSTUNINST_SCRIPT, [], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH, SYNOPKG_PKGVAR: pkgvar, wizard_remove_appdata: 'true' },
    });
    assert.equal(res.status, 0, res.stderr);
    for (const file of ['manager.env', 'ca.crt', 'ca.crt.tmp', 'ca.key', 'ca.key.tmp']) {
      assert.equal(fs.existsSync(path.join(pkgvar, file)), false, `${file} should be deleted`);
    }
    assert.equal(fs.lstatSync(path.join(pkgvar, 'manager.env.tmp')).isSymbolicLink(), true, 'Symlinked target file must not be touched');
    assert.equal(fs.existsSync(externalSecret), true, 'External symlink target must not be touched');
    assert.equal(fs.existsSync(unrelatedFile), true, 'Unrelated files in SYNOPKG_PKGVAR must remain untouched');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
