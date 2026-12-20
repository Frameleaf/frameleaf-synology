'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const https = require('node:https');
const { spawn, spawnSync } = require('node:child_process');

const repoRoot = path.resolve(__dirname, '..');
const scriptsDir = path.join(repoRoot, 'packaging', 'synology', 'scripts');
const systemdDir = path.join(repoRoot, 'packaging', 'synology', 'conf', 'systemd');
const notifyScript = path.join(scriptsDir, 'notify.sh');
const watchScript = path.join(scriptsDir, 'watch-notifications.sh');
const startStopScript = path.join(scriptsDir, 'start-stop-status');
const postinstScript = path.join(scriptsDir, 'postinst');
const postupgradeScript = path.join(scriptsDir, 'postupgrade');
const postuninstScript = path.join(scriptsDir, 'postuninst');
const notifyServicePath = path.join(systemdDir, 'pkg-FrameleafManager-notify.service');
const notifyTimerPath = path.join(systemdDir, 'pkg-FrameleafManager-notify.timer');
const stringsPath = path.join(repoRoot, 'packaging', 'synology', 'texts', 'enu', 'strings');
const mailsPath = path.join(repoRoot, 'packaging', 'synology', 'texts', 'enu', 'mails');

const VALID_EVENTS = [
  'install_complete',
  'upgrade_complete',
  'service_issue',
  'backup_failed',
  'update_available',
];

const MAIL_SECTIONS = [
  { tag: 'FrameleafInstallComplete', category: 'System', title: 'Frameleaf Manager installed' },
  { tag: 'FrameleafUpgradeComplete', category: 'System', title: 'Frameleaf Manager updated' },
  { tag: 'FrameleafServiceIssue', category: 'Important', title: 'Frameleaf Manager needs attention' },
  { tag: 'FrameleafBackupFailed', category: 'Important', title: 'Frameleaf backup needs attention' },
  { tag: 'FrameleafUpdateAvailable', category: 'System', title: 'Frameleaf update available' },
];

function makeStub(filePath, outEnvVar, exitEnvVar) {
  const script = [
    '#!/bin/sh',
    '{',
    "  printf '%s\\n' '---'",
    '  for arg in "$@"; do',
    "    printf '%s\\n' \"$arg\"",
    '  done',
    `} >> "$${outEnvVar}"`,
    `exit "\${${exitEnvVar}:-0}"`,
    '',
  ].join('\n');
  fs.writeFileSync(filePath, script, { mode: 0o755 });
}

function parseCalls(logFile) {
  if (!fs.existsSync(logFile)) {
    return [];
  }
  const raw = fs.readFileSync(logFile, 'utf8');
  const lines = raw.replace(/\n$/, '').split('\n');
  const calls = [];
  let current = null;
  for (const line of lines) {
    if (line === '---') {
      current = [];
      calls.push(current);
    } else if (current !== null) {
      current.push(line);
    }
  }
  return calls;
}

function parseIniSections(content) {
  const sections = new Map();
  let current = null;
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) {
      continue;
    }
    const secMatch = /^\[([^\]]+)\]$/.exec(line);
    if (secMatch) {
      current = new Map();
      sections.set(secMatch[1], current);
      continue;
    }
    if (!current) {
      continue;
    }
    const eqIdx = line.indexOf('=');
    const colonIdx = line.indexOf(':');
    if (eqIdx !== -1 && (colonIdx === -1 || eqIdx < colonIdx)) {
      const key = line.slice(0, eqIdx).trim();
      const value = line.slice(eqIdx + 1).trim();
      current.set(key, value);
    } else if (colonIdx !== -1) {
      const key = line.slice(0, colonIdx).trim();
      const value = line.slice(colonIdx + 1).trim();
      current.set(key, value);
    }
  }
  return sections;
}

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frameleaf-notify-test-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('notify.sh exists and has executable mode 0o755', () => {
  const stat = fs.statSync(notifyScript);
  assert.equal(stat.mode & 0o777, 0o755);
});

test('all 5 valid events invoke synodsmnotify and logger with exact arguments', () => {
  for (const event of VALID_EVENTS) {
    withTempDir((tmpDir) => {
      const binDir = path.join(tmpDir, 'bin');
      fs.mkdirSync(binDir);
      const notifyLog = path.join(tmpDir, 'synodsmnotify.log');
      const loggerLog = path.join(tmpDir, 'logger.log');

      makeStub(path.join(binDir, 'synodsmnotify'), 'STUB_NOTIFY_OUT', 'STUB_NOTIFY_EXIT');
      makeStub(path.join(binDir, 'logger'), 'STUB_LOGGER_OUT', 'STUB_LOGGER_EXIT');

      const result = spawnSync(notifyScript, [event], {
        encoding: 'utf8',
        env: {
          PATH: `${binDir}:/bin:/usr/bin`,
          STUB_NOTIFY_OUT: notifyLog,
          STUB_LOGGER_OUT: loggerLog,
        },
      });

      assert.equal(result.status, 0, `expected exit 0 for ${event}, stderr: ${result.stderr}`);
      assert.deepEqual(parseCalls(notifyLog), [
        [
          '-c',
          'SYNO.SDS.App.FrameleafManager.Instance',
          '@administrators',
          `FrameleafManager:notify:${event}_title`,
          `FrameleafManager:notify:${event}_msg`,
        ],
      ]);
      assert.deepEqual(parseCalls(loggerLog), [
        ['-t', 'FrameleafManager', `event=${event}`],
      ]);
    });
  }
});

test('SYNODSMNOTIFY_BIN override is respected', () => {
  withTempDir((tmpDir) => {
    const customBin = path.join(tmpDir, 'custom-synodsmnotify');
    const notifyLog = path.join(tmpDir, 'custom.log');
    makeStub(customBin, 'STUB_NOTIFY_OUT', 'STUB_NOTIFY_EXIT');

    const result = spawnSync(notifyScript, ['service_issue'], {
      encoding: 'utf8',
      env: {
        PATH: '/bin:/usr/bin',
        SYNODSMNOTIFY_BIN: customBin,
        STUB_NOTIFY_OUT: notifyLog,
      },
    });

    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(parseCalls(notifyLog), [
      [
        '-c',
        'SYNO.SDS.App.FrameleafManager.Instance',
        '@administrators',
        'FrameleafManager:notify:service_issue_title',
        'FrameleafManager:notify:service_issue_msg',
      ],
    ]);
  });
});

test('every referenced notify:* key exists in packaging/synology/texts/enu/strings', () => {
  const sections = parseIniSections(fs.readFileSync(stringsPath, 'utf8'));
  const notifySection = sections.get('notify');
  assert.ok(notifySection, 'strings file must contain a [notify] section');

  for (const event of VALID_EVENTS) {
    const titleKey = `${event}_title`;
    const msgKey = `${event}_msg`;
    assert.ok(notifySection.has(titleKey), `missing [notify] key ${titleKey}`);
    assert.ok(notifySection.has(msgKey), `missing [notify] key ${msgKey}`);
    assert.ok(notifySection.get(titleKey).length > 2, `empty value for ${titleKey}`);
    assert.ok(notifySection.get(msgKey).length > 2, `empty value for ${msgKey}`);
  }
});

test('packaging/synology/texts/enu/mails contains all 5 [Frameleaf...] templates with required headers', () => {
  const content = fs.readFileSync(mailsPath, 'utf8');
  const sections = parseIniSections(content);

  for (const expected of MAIL_SECTIONS) {
    const section = sections.get(expected.tag);
    assert.ok(section, `missing [${expected.tag}] section in mails`);
    assert.equal(section.get('Category'), expected.category, `[${expected.tag}] Category mismatch`);
    assert.equal(section.get('Title'), expected.title, `[${expected.tag}] Title mismatch`);
    assert.ok(section.get('Subject'), `[${expected.tag}] missing Subject`);
    assert.match(section.get('Subject'), /%HOSTNAME%/, `[${expected.tag}] Subject should include %HOSTNAME%`);
    assert.ok(section.get('Content'), `[${expected.tag}] missing Content`);
    assert.match(section.get('Content'), /%HOSTNAME%/, `[${expected.tag}] Content should include %HOSTNAME%`);
    assert.match(section.get('Content'), /%DSM_VER%/, `[${expected.tag}] Content should include %DSM_VER%`);
  }
});

test('invalid, missing, or extra event arguments exit 2 without invoking synodsmnotify or logger', () => {
  const badArgSets = [
    [],
    [''],
    ['unknown_event'],
    ['install_complete', 'extra'],
  ];

  for (const args of badArgSets) {
    withTempDir((tmpDir) => {
      const binDir = path.join(tmpDir, 'bin');
      fs.mkdirSync(binDir);
      const notifyLog = path.join(tmpDir, 'synodsmnotify.log');
      const loggerLog = path.join(tmpDir, 'logger.log');

      makeStub(path.join(binDir, 'synodsmnotify'), 'STUB_NOTIFY_OUT', 'STUB_NOTIFY_EXIT');
      makeStub(path.join(binDir, 'logger'), 'STUB_LOGGER_OUT', 'STUB_LOGGER_EXIT');

      const result = spawnSync(notifyScript, args, {
        encoding: 'utf8',
        env: {
          PATH: `${binDir}:/bin:/usr/bin`,
          STUB_NOTIFY_OUT: notifyLog,
          STUB_LOGGER_OUT: loggerLog,
        },
      });

      assert.equal(result.status, 2, `expected exit 2 for args ${JSON.stringify(args)}`);
      assert.ok(result.stderr.trim().length > 0, `expected stderr diagnostic for args ${JSON.stringify(args)}`);
      assert.deepEqual(parseCalls(notifyLog), []);
      assert.deepEqual(parseCalls(loggerLog), []);
    });
  }
});

test('notify.sh exits 0 when synodsmnotify is missing or exits non-zero', () => {
  // Missing synodsmnotify (and missing logger via empty bin dir)
  withTempDir((tmpDir) => {
    const emptyBin = path.join(tmpDir, 'empty-bin');
    fs.mkdirSync(emptyBin);

    const missingResult = spawnSync('/bin/sh', [notifyScript, 'install_complete'], {
      encoding: 'utf8',
      env: {
        PATH: emptyBin,
        SYNODSMNOTIFY_BIN: path.join(tmpDir, 'does-not-exist'),
      },
    });
    assert.equal(missingResult.status, 0, missingResult.stderr);
  });

  // Failing synodsmnotify and failing logger
  withTempDir((tmpDir) => {
    const binDir = path.join(tmpDir, 'bin');
    fs.mkdirSync(binDir);
    const notifyLog = path.join(tmpDir, 'synodsmnotify.log');
    const loggerLog = path.join(tmpDir, 'logger.log');

    makeStub(path.join(binDir, 'synodsmnotify'), 'STUB_NOTIFY_OUT', 'STUB_NOTIFY_EXIT');
    makeStub(path.join(binDir, 'logger'), 'STUB_LOGGER_OUT', 'STUB_LOGGER_EXIT');

    const failResult = spawnSync(notifyScript, ['backup_failed'], {
      encoding: 'utf8',
      env: {
        PATH: `${binDir}:/bin:/usr/bin`,
        STUB_NOTIFY_OUT: notifyLog,
        STUB_NOTIFY_EXIT: '1',
        STUB_LOGGER_OUT: loggerLog,
        STUB_LOGGER_EXIT: '1',
      },
    });
    assert.equal(failResult.status, 0, failResult.stderr);
    assert.equal(parseCalls(notifyLog).length, 1);
    assert.equal(parseCalls(loggerLog).length, 1);
  });
});

test('postinst and postupgrade persist files atomically and emit lifecycle notifications', () => {
  const cases = [
    { script: postinstScript, expectedEvent: 'install_complete' },
    { script: postupgradeScript, expectedEvent: 'upgrade_complete' },
  ];

  for (const { script, expectedEvent } of cases) {
    withTempDir((tmpDir) => {
      const binDir = path.join(tmpDir, 'bin');
      const pkgDest = path.join(tmpDir, 'pkgdest');
      const pkgVar = path.join(tmpDir, 'pkgvar');
      fs.mkdirSync(binDir);
      fs.mkdirSync(path.join(pkgDest, 'project'), { recursive: true });
      fs.mkdirSync(path.join(pkgDest, 'ui'), { recursive: true });
      fs.mkdirSync(pkgVar, { recursive: true });

      fs.writeFileSync(path.join(pkgDest, 'project', 'retained.env'), 'PORT=2283\n');
      fs.writeFileSync(path.join(pkgDest, 'ui', 'connect.json'), '{"ok":true}\n');
      fs.writeFileSync(path.join(pkgDest, 'project', 'ca.crt'), 'TEST-CERT\n');
      fs.writeFileSync(path.join(pkgDest, 'project', 'ca.key'), 'TEST-KEY\n');

      const notifyLog = path.join(tmpDir, 'synodsmnotify.log');
      const loggerLog = path.join(tmpDir, 'logger.log');
      makeStub(path.join(binDir, 'synodsmnotify'), 'STUB_NOTIFY_OUT', 'STUB_NOTIFY_EXIT');
      makeStub(path.join(binDir, 'logger'), 'STUB_LOGGER_OUT', 'STUB_LOGGER_EXIT');

      const result = spawnSync(script, [], {
        encoding: 'utf8',
        env: {
          PATH: `${binDir}:/bin:/usr/bin`,
          SYNOPKG_PKGDEST: pkgDest,
          SYNOPKG_PKGVAR: pkgVar,
          STUB_NOTIFY_OUT: notifyLog,
          STUB_LOGGER_OUT: loggerLog,
        },
      });

      assert.equal(result.status, 0, result.stderr);
      assert.equal(fs.readFileSync(path.join(pkgVar, 'manager.env'), 'utf8'), 'PORT=2283\n');
      assert.equal(fs.readFileSync(path.join(pkgVar, 'ca.crt'), 'utf8'), 'TEST-CERT\n');
      assert.equal(fs.readFileSync(path.join(pkgVar, 'ca.key'), 'utf8'), 'TEST-KEY\n');
      assert.deepEqual(parseCalls(notifyLog), [
        [
          '-c',
          'SYNO.SDS.App.FrameleafManager.Instance',
          '@administrators',
          `FrameleafManager:notify:${expectedEvent}_title`,
          `FrameleafManager:notify:${expectedEvent}_msg`,
        ],
      ]);
      assert.deepEqual(parseCalls(loggerLog), [
        ['-t', 'FrameleafManager', `event=${expectedEvent}`],
      ]);
    });
  }
});

async function withTempDirAsync(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frameleaf-watch-test-'));
  try {
    return await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function runAsync(command, args, options) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, options);
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (status) => {
      resolve({ status, stdout, stderr });
    });
  });
}

function generateTestCa(dir, hostname) {
  const keyPath = path.join(dir, 'ca.key');
  const certPath = path.join(dir, 'ca.crt');
  const cnfPath = path.join(dir, 'ca.cnf');
  fs.writeFileSync(cnfPath, '[req]\ndistinguished_name=dn\n[dn]\n');
  const res = spawnSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-sha256',
      '-config',
      cnfPath,
      '-days',
      '2',
      '-keyout',
      keyPath,
      '-out',
      certPath,
      '-subj',
      `/CN=${hostname}`,
      '-addext',
      `subjectAltName=DNS:${hostname}`,
      '-addext',
      'basicConstraints=critical,CA:TRUE',
      '-addext',
      'keyUsage=critical,digitalSignature,keyEncipherment,keyCertSign',
    ],
    { encoding: 'utf8' },
  );
  assert.equal(res.status, 0, `openssl req failed: ${res.stderr}`);
  return {
    keyPath,
    certPath,
    key: fs.readFileSync(keyPath),
    cert: fs.readFileSync(certPath),
  };
}

function startStatusServer(tlsOptions, onStatusRequest) {
  return new Promise((resolve, reject) => {
    const server = https.createServer(tlsOptions, (req, res) => {
      if (req.url === '/manager-api/status') {
        if (onStatusRequest) {
          onStatusRequest();
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}\n');
        return;
      }
      res.writeHead(404);
      res.end();
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

function closeServer(server) {
  return new Promise((resolve) => {
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
    server.close(() => resolve());
  });
}

test('watch-notifications.sh has mode 0o755 and systemd notify units have expected configuration', () => {
  const watchStat = fs.statSync(watchScript);
  assert.equal(watchStat.mode & 0o777, 0o755);

  const serviceStat = fs.statSync(notifyServicePath);
  assert.equal(serviceStat.mode & 0o777, 0o644);
  const serviceSections = parseIniSections(fs.readFileSync(notifyServicePath, 'utf8'));
  const svcUnit = serviceSections.get('Unit');
  const svcSection = serviceSections.get('Service');
  assert.ok(svcUnit, 'notify service must have [Unit] section');
  assert.ok(svcSection, 'notify service must have [Service] section');
  assert.equal(svcUnit.get('After'), 'pkgctl-FrameleafManager.service');
  assert.equal(svcSection.get('Type'), 'oneshot');
  assert.equal(svcSection.get('User'), 'FrameleafManager');
  assert.equal(svcSection.get('UMask'), '0077');
  assert.equal(
    svcSection.get('ExecStart'),
    '/var/packages/FrameleafManager/scripts/watch-notifications.sh',
  );
  const rawService = fs.readFileSync(notifyServicePath, 'utf8');
  assert.match(rawService, /^Environment=SYNOPKG_PKGDEST=\/var\/packages\/FrameleafManager\/target$/m);
  assert.match(rawService, /^Environment=SYNOPKG_PKGVAR=\/var\/packages\/FrameleafManager\/var$/m);

  const timerStat = fs.statSync(notifyTimerPath);
  assert.equal(timerStat.mode & 0o777, 0o644);
  const timerSections = parseIniSections(fs.readFileSync(notifyTimerPath, 'utf8'));
  const timerUnit = timerSections.get('Unit');
  const timerSection = timerSections.get('Timer');
  const timerInstall = timerSections.get('Install');
  assert.ok(timerUnit, 'notify timer must have [Unit] section');
  assert.ok(timerSection, 'notify timer must have [Timer] section');
  assert.ok(timerInstall, 'notify timer must have [Install] section');
  assert.equal(timerSection.get('OnBootSec'), '2min');
  assert.equal(timerSection.get('OnUnitActiveSec'), '5min');
  assert.equal(timerSection.get('AccuracySec'), '30s');
  assert.equal(timerSection.get('Persistent'), 'false');
  assert.equal(timerSection.get('Unit'), 'pkg-FrameleafManager-notify.service');
  assert.equal(timerInstall.get('WantedBy'), 'timers.target');
});

test('watch-notifications.sh loopback HTTPS probe handles healthy, outage, cooldown, and recovery', async () => {
  await withTempDirAsync(async (tmpDir) => {
    const binDir = path.join(tmpDir, 'bin');
    const pkgDest = path.join(tmpDir, 'pkgdest');
    const pkgVar = path.join(tmpDir, 'pkgvar');
    const projectDir = path.join(pkgDest, 'project');
    fs.mkdirSync(binDir, { recursive: true });
    fs.mkdirSync(projectDir, { recursive: true });
    fs.mkdirSync(pkgVar, { recursive: true });

    const notifyLog = path.join(tmpDir, 'synodsmnotify.log');
    const loggerLog = path.join(tmpDir, 'logger.log');
    makeStub(path.join(binDir, 'synodsmnotify'), 'STUB_NOTIFY_OUT', 'STUB_NOTIFY_EXIT');
    makeStub(path.join(binDir, 'logger'), 'STUB_LOGGER_OUT', 'STUB_LOGGER_EXIT');

    const hostname = 'nas.frameleaf.test';
    const ca = generateTestCa(projectDir, hostname);
    const envPath = path.join(projectDir, '.env');

    const runWatch = (epoch) =>
      runAsync(watchScript, [], {
        env: {
          PATH: `${binDir}:/usr/bin:/bin:/opt/homebrew/bin:/usr/local/bin`,
          SYNOPKG_PKGDEST: pkgDest,
          SYNOPKG_PKGVAR: pkgVar,
          FRAMELEAF_NOW_EPOCH: String(epoch),
          STUB_NOTIFY_OUT: notifyLog,
          STUB_LOGGER_OUT: loggerLog,
        },
      });

    // 1. Healthy loopback HTTPS server -> no service_issue notification.
    let statusHits = 0;
    const first = await startStatusServer({ key: ca.key, cert: ca.cert }, () => {
      statusHits += 1;
    });
    fs.writeFileSync(envPath, `HOSTNAME=${hostname}\nMANAGER_PORT=${first.port}\n`);
    try {
      const healthyRes = await runWatch(1700000000);
      assert.equal(healthyRes.status, 0, healthyRes.stderr);
      assert.equal(statusHits, 1, 'expected curl probe to hit /manager-api/status');
      assert.deepEqual(parseCalls(notifyLog), []);
    } finally {
      await closeServer(first.server);
    }

    // 2. Server stopped/unreachable -> fires service_issue once.
    const outage1 = await runWatch(1700000100);
    assert.equal(outage1.status, 0, outage1.stderr);
    assert.equal(parseCalls(notifyLog).length, 1);
    assert.deepEqual(parseCalls(notifyLog)[0], [
      '-c',
      'SYNO.SDS.App.FrameleafManager.Instance',
      '@administrators',
      'FrameleafManager:notify:service_issue_title',
      'FrameleafManager:notify:service_issue_msg',
    ]);
    assert.match(
      fs.readFileSync(path.join(pkgVar, 'notify-state.env'), 'utf8'),
      /^LAST_SERVICE_ISSUE=1700000100$/m,
    );

    // 3. Second run within 3600s cooldown -> suppressed.
    const outageCooldown = await runWatch(1700001000);
    assert.equal(outageCooldown.status, 0, outageCooldown.stderr);
    assert.equal(parseCalls(notifyLog).length, 1);

    // 4. After 3600s cooldown expires -> fires again.
    const outageExpired = await runWatch(1700003700);
    assert.equal(outageExpired.status, 0, outageExpired.stderr);
    assert.equal(parseCalls(notifyLog).length, 2);

    // 5. Server recovers -> clears LAST_SERVICE_ISSUE without firing.
    const second = await startStatusServer({ key: ca.key, cert: ca.cert }, () => {
      statusHits += 1;
    });
    fs.writeFileSync(envPath, `HOSTNAME=${hostname}\nMANAGER_PORT=${second.port}\n`);
    try {
      const recovered = await runWatch(1700003800);
      assert.equal(recovered.status, 0, recovered.stderr);
      assert.equal(statusHits, 2);
      assert.equal(parseCalls(notifyLog).length, 2);
      assert.doesNotMatch(
        fs.readFileSync(path.join(pkgVar, 'notify-state.env'), 'utf8'),
        /LAST_SERVICE_ISSUE=/,
      );
    } finally {
      await closeServer(second.server);
    }

    // 6. Subsequent outage immediately after recovery (well within 3600s) -> notifies immediately.
    const outageAfterRecovery = await runWatch(1700003860);
    assert.equal(outageAfterRecovery.status, 0, outageAfterRecovery.stderr);
    assert.equal(parseCalls(notifyLog).length, 3);
  });
});

test('watch-notifications.sh processes runtime-events.json with cooldown, clear, and safety guards', () => {
  withTempDir((tmpDir) => {
    const binDir = path.join(tmpDir, 'bin');
    const pkgDest = path.join(tmpDir, 'pkgdest');
    const pkgVar = path.join(tmpDir, 'pkgvar');
    fs.mkdirSync(binDir, { recursive: true });
    fs.mkdirSync(pkgDest, { recursive: true });
    fs.mkdirSync(pkgVar, { recursive: true });

    const notifyLog = path.join(tmpDir, 'synodsmnotify.log');
    const loggerLog = path.join(tmpDir, 'logger.log');
    makeStub(path.join(binDir, 'synodsmnotify'), 'STUB_NOTIFY_OUT', 'STUB_NOTIFY_EXIT');
    makeStub(path.join(binDir, 'logger'), 'STUB_LOGGER_OUT', 'STUB_LOGGER_EXIT');

    const markerPath = path.join(pkgVar, 'runtime-events.json');
    const statePath = path.join(pkgVar, 'notify-state.env');

    const runWatch = (epoch) =>
      spawnSync(watchScript, [], {
        encoding: 'utf8',
        env: {
          PATH: `${binDir}:/usr/bin:/bin:/opt/homebrew/bin:/usr/local/bin`,
          SYNOPKG_PKGDEST: pkgDest,
          SYNOPKG_PKGVAR: pkgVar,
          FRAMELEAF_NOW_EPOCH: String(epoch),
          STUB_NOTIFY_OUT: notifyLog,
          STUB_LOGGER_OUT: loggerLog,
        },
      });

    // True flags fire backup_failed and update_available once.
    fs.writeFileSync(
      markerPath,
      JSON.stringify({ backup_failed: true, update_available: true }) + '\n',
    );
    let res = runWatch(1700000000);
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(
      parseCalls(notifyLog).map((call) => call[3]),
      [
        'FrameleafManager:notify:backup_failed_title',
        'FrameleafManager:notify:update_available_title',
      ],
    );

    // Within cooldown -> suppressed.
    res = runWatch(1700001800);
    assert.equal(res.status, 0, res.stderr);
    assert.equal(parseCalls(notifyLog).length, 2);

    // After cooldown -> fires again.
    res = runWatch(1700003600);
    assert.equal(res.status, 0, res.stderr);
    assert.equal(parseCalls(notifyLog).length, 4);

    // Explicit false clears cooldown state.
    fs.writeFileSync(
      markerPath,
      JSON.stringify({ backup_failed: false, update_available: false }) + '\n',
    );
    res = runWatch(1700003700);
    assert.equal(res.status, 0, res.stderr);
    assert.equal(parseCalls(notifyLog).length, 4);
    const clearedState = fs.readFileSync(statePath, 'utf8');
    assert.doesNotMatch(clearedState, /LAST_BACKUP_FAILED=/);
    assert.doesNotMatch(clearedState, /LAST_UPDATE_AVAILABLE=/);

    // Re-triggered immediately after clearing -> fires without waiting 3600s.
    fs.writeFileSync(markerPath, JSON.stringify({ backup_failed: true, service_issue: true }) + '\n');
    res = runWatch(1700003760);
    assert.equal(res.status, 0, res.stderr);
    assert.equal(parseCalls(notifyLog).length, 6);
    assert.equal(parseCalls(notifyLog)[4][3], 'FrameleafManager:notify:backup_failed_title');
    assert.equal(parseCalls(notifyLog)[5][3], 'FrameleafManager:notify:service_issue_title');

    // Clear again before safety guard tests.
    fs.writeFileSync(markerPath, JSON.stringify({ backup_failed: false, service_issue: false }) + '\n');
    res = runWatch(1700003800);
    assert.equal(res.status, 0, res.stderr);
    assert.equal(parseCalls(notifyLog).length, 6);
    assert.doesNotMatch(fs.readFileSync(statePath, 'utf8'), /LAST_SERVICE_ISSUE=/);

    // Symlinked runtime-events.json is safely ignored.
    const realTarget = path.join(tmpDir, 'external-events.json');
    fs.writeFileSync(realTarget, JSON.stringify({ backup_failed: true, service_issue: true }) + '\n');
    fs.unlinkSync(markerPath);
    fs.symlinkSync(realTarget, markerPath);
    res = runWatch(1700010000);
    assert.equal(res.status, 0, res.stderr);
    assert.equal(parseCalls(notifyLog).length, 6);
    fs.unlinkSync(markerPath);

    // Oversized (>16384 bytes) runtime-events.json is safely ignored.
    const oversized = JSON.stringify({
      backup_failed: true,
      update_available: true,
      padding: 'x'.repeat(17000),
    });
    assert.ok(Buffer.byteLength(oversized, 'utf8') > 16384);
    fs.writeFileSync(markerPath, oversized);
    res = runWatch(1700020000);
    assert.equal(res.status, 0, res.stderr);
    assert.equal(parseCalls(notifyLog).length, 6);

    // Invalid JSON exits 0 without firing notifications.
    fs.writeFileSync(markerPath, '{not valid json');
    res = runWatch(1700030000);
    assert.equal(res.status, 0, res.stderr);
    assert.equal(parseCalls(notifyLog).length, 6);
  });
});

test('start-stop-status start and stop manage notify timer via synosystemctl and tolerate absence', () => {
  withTempDir((tmpDir) => {
    const binDir = path.join(tmpDir, 'bin');
    fs.mkdirSync(binDir);
    const ctlLog = path.join(tmpDir, 'synosystemctl.log');
    makeStub(path.join(binDir, 'synosystemctl'), 'STUB_CTL_OUT', 'STUB_CTL_EXIT');

    const startRes = spawnSync(startStopScript, ['start'], {
      encoding: 'utf8',
      env: {
        PATH: `${binDir}:/bin:/usr/bin`,
        STUB_CTL_OUT: ctlLog,
      },
    });
    assert.equal(startRes.status, 0, startRes.stderr);

    const stopRes = spawnSync(startStopScript, ['stop'], {
      encoding: 'utf8',
      env: {
        PATH: `${binDir}:/bin:/usr/bin`,
        STUB_CTL_OUT: ctlLog,
      },
    });
    assert.equal(stopRes.status, 0, stopRes.stderr);

    assert.deepEqual(parseCalls(ctlLog), [
      ['start', 'pkg-FrameleafManager-notify.timer'],
      ['stop', 'pkg-FrameleafManager-notify.timer'],
    ]);

    // Non-zero exit from synosystemctl still exits 0.
    const failStartRes = spawnSync(startStopScript, ['start'], {
      encoding: 'utf8',
      env: {
        PATH: `${binDir}:/bin:/usr/bin`,
        STUB_CTL_OUT: ctlLog,
        STUB_CTL_EXIT: '1',
      },
    });
    assert.equal(failStartRes.status, 0, failStartRes.stderr);

    // Missing synosystemctl still exits 0 for both start and stop.
    const emptyBin = path.join(tmpDir, 'empty-bin');
    fs.mkdirSync(emptyBin);
    for (const action of ['start', 'stop']) {
      const missingRes = spawnSync('/bin/sh', [startStopScript, action], {
        encoding: 'utf8',
        env: { PATH: emptyBin },
      });
      assert.equal(missingRes.status, 0, missingRes.stderr);
    }
  });
});

test('postuninst removes notification state files when wizard_remove_appdata=true', () => {
  withTempDir((tmpDir) => {
    const pkgVar = path.join(tmpDir, 'pkgvar');
    fs.mkdirSync(pkgVar, { recursive: true });
    for (const name of ['notify-state.env', 'notify-state.env.tmp', 'runtime-events.json']) {
      fs.writeFileSync(path.join(pkgVar, name), 'test\n');
    }
    const keepFile = path.join(pkgVar, 'user-custom.txt');
    fs.writeFileSync(keepFile, 'keep\n');

    // When wizard_remove_appdata=false, preserve files.
    let res = spawnSync(postuninstScript, [], {
      encoding: 'utf8',
      env: {
        PATH: '/bin:/usr/bin',
        SYNOPKG_PKGVAR: pkgVar,
        wizard_remove_appdata: 'false',
      },
    });
    assert.equal(res.status, 0, res.stderr);
    assert.ok(fs.existsSync(path.join(pkgVar, 'notify-state.env')));
    assert.ok(fs.existsSync(path.join(pkgVar, 'runtime-events.json')));

    // When wizard_remove_appdata=true, remove package-owned notification state files only.
    res = spawnSync(postuninstScript, [], {
      encoding: 'utf8',
      env: {
        PATH: '/bin:/usr/bin',
        SYNOPKG_PKGVAR: pkgVar,
        wizard_remove_appdata: 'true',
      },
    });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(fs.existsSync(path.join(pkgVar, 'notify-state.env')), false);
    assert.equal(fs.existsSync(path.join(pkgVar, 'notify-state.env.tmp')), false);
    assert.equal(fs.existsSync(path.join(pkgVar, 'runtime-events.json')), false);
    assert.equal(fs.existsSync(keepFile), true);
  });
});
