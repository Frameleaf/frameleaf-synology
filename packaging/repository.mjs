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
const releases = [{version, filename, size:81920, sha256}];
const architectures = new Set('x86_64 x64 amd64 aarch64 arm64 armv8 apollolake avoton braswell broadwell broadwellnk broadwellntb broadwellntbap bromolow cedarview coffeelake denverton geminilake grantley kvmx64 purley skylaked v1000 rtd1296 armada37xx rtd1619 rtd1619b'.split(' '));

export async function createRepositoryHandler({directory = fileURLToPath(new URL('../dist/package-center/', import.meta.url))} = {}) {
  const downloads = new Map();
  for (const release of releases) {
    const file = join(directory, release.version, release.filename);
    const stat = await lstat(file);
    assert(stat.isFile() && stat.size === release.size, 'Unexpected SPK file');
    const bytes = await readFile(file);
    assert(createHash('sha256').update(bytes).digest('hex') === release.sha256, 'SPK integrity mismatch');
    downloads.set(`/synology/files/${release.version}/${release.filename}`, {...release, bytes});
  }
  const {bytes} = downloads.get(downloadPath);
  const entry = {
    package: 'FrameleafManager', version, dname: 'Frameleaf Manager',
    desc: 'Set up and manage your photo library in a native Synology DSM app.',
    link: `https://frameleaf.app${downloadPath}`,
    md5: createHash('md5').update(bytes).digest('hex'), size: bytes.length,
    thumbnail: [], snapshot: [], qinst: false, qupgrade: false, qstart: false,
    startable: 'yes', deppkgs: 'ContainerManager>=1432', conflictpkgs: null,
    maintainer: 'Frameleaf', maintainer_url: 'https://frameleaf.app/docs/nas/synology/',
    changelog: 'Native DSM Manager package with reproducible SDK assets and the latest authenticated Manager.',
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
