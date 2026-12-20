import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, lstat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

const version = '0.1.0-16';
const filename = `FrameleafManager-noarch-${version}.spk`;
const downloadPath = `/synology/files/${version}/${filename}`;
const sha256 = '77d73e93e04eda22e0f49a0a228d994bf233ccc897a58de987437aff26330212';
// Append qualified releases here; retain prior pins so published links keep working.
const releases = [{version, filename, size: 81920, sha256, downloadPath}];
const architectures = new Set(
  'x86_64 x64 amd64 aarch64 arm64 armv8 apollolake avoton braswell broadwell broadwellnk broadwellnkv2 broadwellntb broadwellntbap bromolow cedarview coffeelake denverton epyc7002 geminilake geminilakenk grantley kvmcloud kvmx64 nextkvmx64 purley r1000 r1000nk skylaked v1000 v1000nk rtd1296 armada37xx rtd1619 rtd1619b'.split(' ')
);
export const VERSION_PATTERN = /^\d+\.\d+\.\d+-[1-9][0-9]*$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const MD5_PATTERN = /^[0-9a-f]{32}$/;
const MAX_CHANGELOG_LENGTH = 1024;
const DEFAULT_CHANGELOG = 'Native DSM Manager package with reproducible SDK assets and the latest authenticated Manager.';

export function validateReleases(list) {
  assert(Array.isArray(list) && list.length > 0, 'At least one release is required');
  const seenVersions = new Set();
  return list.map((item) => {
    assert(item && typeof item === 'object' && !Array.isArray(item), 'Release entry must be an object');
    assert(typeof item.version === 'string' && VERSION_PATTERN.test(item.version), `Invalid release version: ${item.version}`);
    assert(!seenVersions.has(item.version), `Duplicate release version: ${item.version}`);
    seenVersions.add(item.version);
    const expectedFilename = `FrameleafManager-noarch-${item.version}.spk`;
    assert(item.filename === expectedFilename, `Invalid release filename for ${item.version}`);
    assert(Number.isSafeInteger(item.size) && item.size > 0, `Invalid release size for ${item.version}`);
    assert(typeof item.sha256 === 'string' && SHA256_PATTERN.test(item.sha256), `Invalid release sha256 for ${item.version}`);
    const expectedDownloadPath = `/synology/files/${item.version}/${expectedFilename}`;
    if (item.downloadPath !== undefined) {
      assert(item.downloadPath === expectedDownloadPath, `Invalid release downloadPath for ${item.version}`);
    }
    const normalized = {
      version: item.version,
      filename: expectedFilename,
      size: item.size,
      sha256: item.sha256,
      downloadPath: expectedDownloadPath,
    };
    if (item.md5 !== undefined) {
      assert(typeof item.md5 === 'string' && MD5_PATTERN.test(item.md5), `Invalid release md5 for ${item.version}`);
      normalized.md5 = item.md5;
    }
    if (item.changelog !== undefined) {
      assert(typeof item.changelog === 'string', `Invalid release changelog for ${item.version}`);
      const trimmed = item.changelog.trim();
      assert(trimmed.length <= MAX_CHANGELOG_LENGTH, `Release changelog exceeds ${MAX_CHANGELOG_LENGTH} characters for ${item.version}`);
      if (trimmed.length > 0) normalized.changelog = trimmed;
    }
    return normalized;
  });
}

async function loadReleasesFromManifest(directory) {
  const manifestPath = join(directory, 'releases.json');
  let stat;
  try {
    stat = await lstat(manifestPath);
  } catch (error) {
    if (error && error.code === 'ENOENT') return null;
    throw error;
  }
  assert(stat.isFile() && !stat.isSymbolicLink(), 'Unexpected releases.json file');
  const parsed = JSON.parse(await readFile(manifestPath, 'utf8'));
  const list = Array.isArray(parsed)
    ? parsed
    : (parsed && typeof parsed === 'object' ? parsed.releases : null);
  return validateReleases(list);
}

export async function createRepositoryHandler({
  directory = fileURLToPath(new URL('../dist/package-center/', import.meta.url)),
  releases: explicitReleases,
} = {}) {
  const activeReleases = explicitReleases !== undefined
    ? validateReleases(explicitReleases)
    : ((await loadReleasesFromManifest(directory)) ?? validateReleases(releases));
  const downloads = new Map();
  let latest;
  for (const release of activeReleases) {
    const file = join(directory, release.version, release.filename);
    const stat = await lstat(file);
    assert(stat.isFile() && stat.size === release.size, 'Unexpected SPK file');
    const bytes = await readFile(file);
    assert(createHash('sha256').update(bytes).digest('hex') === release.sha256, 'SPK integrity mismatch');
    const md5 = createHash('md5').update(bytes).digest('hex');
    if (release.md5 !== undefined) {
      assert(md5 === release.md5, 'SPK integrity mismatch');
    }
    const releaseDownloadPath = release.downloadPath ?? `/synology/files/${release.version}/${release.filename}`;
    latest = {...release, md5, downloadPath: releaseDownloadPath, bytes};
    downloads.set(releaseDownloadPath, latest);
  }
  const entry = {
    package: 'FrameleafManager', version: latest.version, dname: 'Frameleaf Manager',
    desc: 'Set up and manage your photo library in a native Synology DSM app.',
    link: `https://frameleaf.app${latest.downloadPath}`,
    md5: latest.md5, size: latest.bytes.length,
    thumbnail: [
      'https://frameleaf.app/synology/assets/icon-72.png',
      'https://frameleaf.app/synology/assets/icon-256.png',
    ],
    snapshot: [
      'https://frameleaf.app/synology/assets/overview.png',
      'https://frameleaf.app/synology/assets/storage.png',
    ],
    qinst: false, qupgrade: false, qstart: false,
    startable: 'yes', deppkgs: 'ContainerManager>=1432', conflictpkgs: null,
    maintainer: 'Frameleaf', maintainer_url: 'https://frameleaf.app/docs/nas/synology/',
    support_url: 'https://frameleaf.app/help/',
    changelog: latest.changelog || DEFAULT_CHANGELOG,
  };
  return async function servePackages(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const catalog = url.pathname === '/synology/packages' || url.pathname === '/synology/packages/';
    const download = downloads.get(url.pathname);
    if (!catalog && !download) return false;
    const send = (status, data) => { res.writeHead(status); res.end(JSON.stringify(data)); };
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    if (!['GET', 'HEAD', ...(catalog ? ['POST'] : [])].includes(req.method)) {
      res.setHeader('Allow', catalog ? 'GET, HEAD, POST' : 'GET, HEAD'); send(405, {error:'Method not allowed'}); return true;
    }
    if (!catalog) {
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Length', download.bytes.length);
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('ETag', `"${download.sha256}"`);
      res.setHeader('Content-Disposition', `attachment; filename="${download.filename}"`);
      res.writeHead(200); res.end(req.method === 'HEAD' ? undefined : download.bytes); return true;
    }
    const params = url.searchParams;
    if (req.method === 'POST') {
      if (!req.headers['content-type']?.startsWith('application/x-www-form-urlencoded')) { send(415, {error:'Use form encoding'}); return true; }
      let length = 0; const parts = [];
      for await (const part of req) {
        length += part.length;
        if (length > 8192) { send(413, {error:'Request too large'}); return true; }
        parts.push(part);
      }
      for (const [key, value] of new URLSearchParams(Buffer.concat(parts).toString('utf8'))) params.set(key, value);
    }
    // shortcut: only DSM 7 and the Manager release's 64-bit architectures; qualify new DSM majors before adding them.
    const compatible = params.get('major') === '7' && /^\d{5,6}$/.test(params.get('build') ?? '') && Number(params.get('build')) >= 72806 &&
      architectures.has(params.get('arch'));
    const body = JSON.stringify({packages: compatible ? [entry] : []});
    res.writeHead(200); res.end(req.method === 'HEAD' ? undefined : body); return true;
  };
}
