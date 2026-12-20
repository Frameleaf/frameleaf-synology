'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '..');
const textsDir = path.join(repoRoot, 'packaging', 'synology', 'texts');
const infoInPath = path.join(repoRoot, 'packaging', 'synology', 'INFO.in');

const LOCALES = ['enu', 'ger', 'fre', 'jpn', 'cht', 'chs', 'spn', 'nld'];
const VALID_MAIL_CATEGORIES = new Set(['System', 'Important']);
const REQUIRED_MAIL_HEADERS = ['Category', 'Title', 'Subject', 'Content'];
const EXPECTED_MAIL_SECTIONS = [
  'FrameleafInstallComplete',
  'FrameleafUpgradeComplete',
  'FrameleafServiceIssue',
  'FrameleafBackupFailed',
  'FrameleafUpdateAvailable',
];

function parseStringsFile(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  const sections = new Map();
  let currentName = null;
  let current = null;

  for (const [index, rawLine] of content.split(/\r?\n/).entries()) {
    const lineNo = index + 1;
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) {
      continue;
    }

    const secMatch = /^\[([A-Za-z0-9_.-]+)\]$/.exec(line);
    if (secMatch) {
      currentName = secMatch[1];
      assert.equal(
        sections.has(currentName),
        false,
        `${filePath}:${lineNo}: duplicate section [${currentName}]`,
      );
      current = new Map();
      sections.set(currentName, current);
      continue;
    }

    assert.ok(current, `${filePath}:${lineNo}: key-value entry outside a section: ${line}`);
    const kvMatch = /^([A-Za-z0-9_]+)\s*=\s*"([^"]*)"$/.exec(line);
    assert.ok(kvMatch, `${filePath}:${lineNo}: malformed strings entry: ${line}`);
    const [, key, value] = kvMatch;
    assert.equal(
      current.has(key),
      false,
      `${filePath}:${lineNo}: duplicate key "${key}" in [${currentName}]`,
    );
    current.set(key, value);
  }

  return sections;
}

function parseMailsFile(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  const sections = new Map();
  let currentName = null;
  let current = null;

  for (const [index, rawLine] of content.split(/\r?\n/).entries()) {
    const lineNo = index + 1;
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) {
      continue;
    }

    const secMatch = /^\[([A-Za-z0-9_.-]+)\]$/.exec(line);
    if (secMatch) {
      currentName = secMatch[1];
      assert.equal(
        sections.has(currentName),
        false,
        `${filePath}:${lineNo}: duplicate section [${currentName}]`,
      );
      current = new Map();
      sections.set(currentName, current);
      continue;
    }

    assert.ok(current, `${filePath}:${lineNo}: mail header outside a section: ${line}`);
    const colonIdx = line.indexOf(':');
    assert.notEqual(colonIdx, -1, `${filePath}:${lineNo}: malformed mail header: ${line}`);
    const key = line.slice(0, colonIdx).trim();
    const value = line.slice(colonIdx + 1).trim();
    assert.ok(key.length > 0, `${filePath}:${lineNo}: empty header key`);
    assert.equal(
      current.has(key),
      false,
      `${filePath}:${lineNo}: duplicate header "${key}" in [${currentName}]`,
    );
    current.set(key, value);
  }

  return sections;
}

function parseInfoFile(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  const fields = new Map();

  for (const [index, rawLine] of content.split(/\r?\n/).entries()) {
    const lineNo = index + 1;
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const match = /^([A-Za-z0-9_]+)="([^"]*)"$/.exec(line);
    assert.ok(match, `${filePath}:${lineNo}: malformed INFO.in field: ${line}`);
    const [, key, value] = match;
    assert.equal(fields.has(key), false, `${filePath}:${lineNo}: duplicate INFO.in field "${key}"`);
    fields.set(key, value);
  }

  return fields;
}

test('all 8 Synology DSM locale directories exist with strings and mails files', () => {
  for (const locale of LOCALES) {
    const localeDir = path.join(textsDir, locale);
    assert.ok(fs.existsSync(localeDir), `missing locale directory: ${locale}`);
    assert.ok(fs.lstatSync(localeDir).isDirectory(), `locale path must be a directory: ${locale}`);

    for (const fileName of ['strings', 'mails']) {
      const filePath = path.join(localeDir, fileName);
      assert.ok(fs.existsSync(filePath), `missing ${locale}/${fileName}`);
      assert.ok(fs.lstatSync(filePath).isFile(), `${locale}/${fileName} must be a regular file`);
    }
  }
});

test('every locale strings file parses cleanly and matches enu/strings sections and keys', () => {
  const enuSections = parseStringsFile(path.join(textsDir, 'enu', 'strings'));
  const expectedSectionNames = [...enuSections.keys()];
  assert.deepEqual(expectedSectionNames, ['app', 'notify']);

  for (const locale of LOCALES) {
    const filePath = path.join(textsDir, locale, 'strings');
    const sections = parseStringsFile(filePath);
    assert.deepEqual(
      [...sections.keys()],
      expectedSectionNames,
      `${locale}/strings section list must match enu/strings`,
    );

    for (const [sectionName, enuKeys] of enuSections.entries()) {
      const localeKeys = sections.get(sectionName);
      assert.deepEqual(
        [...localeKeys.keys()],
        [...enuKeys.keys()],
        `${locale}/strings [${sectionName}] keys must match enu/strings`,
      );

      for (const [key, value] of localeKeys.entries()) {
        assert.ok(
          value.trim().length > 0,
          `${locale}/strings [${sectionName}] "${key}" must be non-empty`,
        );
      }
    }
  }
});

test('every locale mails file has all 5 sections, required headers, valid categories, and placeholders', () => {
  const enuMails = parseMailsFile(path.join(textsDir, 'enu', 'mails'));
  assert.deepEqual([...enuMails.keys()], EXPECTED_MAIL_SECTIONS);

  for (const locale of LOCALES) {
    const filePath = path.join(textsDir, locale, 'mails');
    const sections = parseMailsFile(filePath);
    assert.deepEqual(
      [...sections.keys()],
      EXPECTED_MAIL_SECTIONS,
      `${locale}/mails section list must match enu/mails`,
    );

    for (const sectionName of EXPECTED_MAIL_SECTIONS) {
      const section = sections.get(sectionName);
      const enuSection = enuMails.get(sectionName);
      assert.deepEqual(
        [...section.keys()],
        REQUIRED_MAIL_HEADERS,
        `${locale}/mails [${sectionName}] must contain exact required headers`,
      );

      for (const header of REQUIRED_MAIL_HEADERS) {
        assert.ok(
          section.get(header).trim().length > 0,
          `${locale}/mails [${sectionName}] header "${header}" must be non-empty`,
        );
      }

      const category = section.get('Category');
      assert.ok(
        VALID_MAIL_CATEGORIES.has(category),
        `${locale}/mails [${sectionName}] has invalid Category "${category}"`,
      );
      assert.equal(
        category,
        enuSection.get('Category'),
        `${locale}/mails [${sectionName}] Category must match enu/mails`,
      );

      assert.match(
        section.get('Subject'),
        /%HOSTNAME%/,
        `${locale}/mails [${sectionName}] Subject must preserve %HOSTNAME%`,
      );
      assert.match(
        section.get('Content'),
        /%HOSTNAME%/,
        `${locale}/mails [${sectionName}] Content must preserve %HOSTNAME%`,
      );
      assert.match(
        section.get('Content'),
        /%DSM_VER%/,
        `${locale}/mails [${sectionName}] Content must preserve %DSM_VER%`,
      );
    }
  }
});

test('packaging/synology/INFO.in defines non-empty localized displayname and description for all 8 locales', () => {
  const fields = parseInfoFile(infoInPath);

  for (const locale of LOCALES) {
    const displayKey = `displayname_${locale}`;
    const descKey = `description_${locale}`;

    assert.ok(fields.has(displayKey), `INFO.in missing ${displayKey}`);
    assert.ok(fields.get(displayKey).trim().length > 0, `INFO.in ${displayKey} must be non-empty`);

    assert.ok(fields.has(descKey), `INFO.in missing ${descKey}`);
    assert.ok(fields.get(descKey).trim().length > 0, `INFO.in ${descKey} must be non-empty`);
  }
});
