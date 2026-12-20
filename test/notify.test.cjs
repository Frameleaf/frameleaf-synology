'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const repoRoot = path.resolve(__dirname, '..');
const scriptsDir = path.join(repoRoot, 'packaging', 'synology', 'scripts');
const notifyScript = path.join(scriptsDir, 'notify.sh');
const postinstScript = path.join(scriptsDir, 'postinst');
const postupgradeScript = path.join(scriptsDir, 'postupgrade');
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
