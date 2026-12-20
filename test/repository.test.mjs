import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {access, mkdtemp, mkdir, readFile, writeFile, rm, symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRepositoryHandler} from '../packaging/repository.mjs';

const DEFAULT_VERSION = '0.1.0-16';
const DEFAULT_FILENAME = `FrameleafManager-noarch-${DEFAULT_VERSION}.spk`;
const DEFAULT_SHA256 = '77d73e93e04eda22e0f49a0a228d994bf233ccc897a58de987437aff26330212';
const REAL_SPK_PATH = fileURLToPath(new URL(`../dist/package-center/${DEFAULT_VERSION}/${DEFAULT_FILENAME}`, import.meta.url));

async function prepareRepositoryFixture() {
  try {
    await access(REAL_SPK_PATH);
    return {
      options: {},
      version: DEFAULT_VERSION,
      filename: DEFAULT_FILENAME,
      sha256: DEFAULT_SHA256,
      sourceFile: REAL_SPK_PATH,
      cleanup: async () => {},
    };
  } catch {
    const directory = await mkdtemp(join(tmpdir(), 'frameleaf-repository-fixture-'));
    const releaseDir = join(directory, DEFAULT_VERSION);
    const sourceFile = join(releaseDir, DEFAULT_FILENAME);
    await mkdir(releaseDir, {recursive: true});
    const bytes = Buffer.from('frameleaf-manager-synology-spk-test-fixture-v0.1.0-16');
    await writeFile(sourceFile, bytes);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const releases = [{
      version: DEFAULT_VERSION,
      filename: DEFAULT_FILENAME,
      size: bytes.length,
      sha256,
      downloadPath: `/synology/files/${DEFAULT_VERSION}/${DEFAULT_FILENAME}`,
    }];
    return {
      options: {directory, releases},
      version: DEFAULT_VERSION,
      filename: DEFAULT_FILENAME,
      sha256,
      sourceFile,
      cleanup: () => rm(directory, {recursive: true, force: true}),
    };
  }
}

test('catalog filters firmware and architecture; immutable download matches catalog checksums', async () => {
  const fixture = await prepareRepositoryFixture();
  const handler = await createRepositoryHandler(fixture.options);
  const server = createServer(async (req, res) => { if (!await handler(req, res)) { res.writeHead(404); res.end(); } });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const route = '/synology/packages';
    const query = '?arch=x86_64&major=7&minor=2&micro=2&build=72806&language=enu';
    const entry = (await (await fetch(base + route + query)).json()).packages[0];
    assert.equal(entry.package, 'FrameleafManager');
    assert.equal(entry.version, fixture.version);
    assert.equal(entry.qinst, false);
    assert.equal(entry.qupgrade, false);
    assert.equal(entry.qstart, false);
    assert.equal(entry.startable, 'yes');
    assert.equal(entry.deppkgs, 'ContainerManager>=1432');
    assert.deepEqual(entry.thumbnail, [
      'https://frameleaf.app/synology/assets/icon-72.png',
      'https://frameleaf.app/synology/assets/icon-256.png',
    ]);
    assert.deepEqual(entry.snapshot, [
      'https://frameleaf.app/synology/assets/overview.png',
      'https://frameleaf.app/synology/assets/storage.png',
    ]);
    assert.equal(entry.support_url, 'https://frameleaf.app/help/');
    for (const url of [...entry.thumbnail, ...entry.snapshot, entry.support_url]) {
      assert.match(url, /^https:\/\/frameleaf\.app\//);
    }

    for (const invalid of [
      '?arch=armv7&major=7&build=72806',
      '?arch=alpine&major=7&build=72806',
      '?arch=armada38x&major=7&build=72806',
      '?arch=evansport&major=7&build=72806',
      '?arch=comcerto2k&major=7&build=72806',
      '?arch=monaco&major=7&build=72806',
      '?arch=aarch64&major=7&build=72805',
      '?arch=x86_64&major=8&build=90000',
      '?arch=x86_64&major=7&build=72806junk',
    ]) {
      assert.deepEqual((await (await fetch(base + route + invalid)).json()).packages, []);
    }

    for (const arch of [
      'apollolake', 'rtd1296', 'armada37xx', 'rtd1619b',
      'r1000', 'r1000nk', 'v1000nk', 'epyc7002',
      'geminilakenk', 'broadwellnkv2', 'kvmcloud', 'nextkvmx64',
    ]) {
      assert.deepEqual((await (await fetch(base + route + query.replace('x86_64', arch))).json()).packages, [entry]);
    }

    const post = await fetch(base + route, {method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded'}, body: query.slice(1)});
    assert.deepEqual((await post.json()).packages, [entry]);
    const download = await fetch(base + new URL(entry.link).pathname);
    const bytes = Buffer.from(await download.arrayBuffer());
    assert.equal(createHash('md5').update(bytes).digest('hex'), entry.md5);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), fixture.sha256);
    assert.equal(bytes.length, entry.size);
    assert.match(download.headers.get('cache-control'), /immutable/);
    assert.equal((await fetch(base + new URL(entry.link).pathname, {method: 'HEAD'})).headers.get('content-length'), String(bytes.length));
    assert.equal((await fetch(base + route, {method: 'DELETE'})).status, 405);
    assert.equal((await fetch(base + route, {method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded'}, body: 'x'.repeat(9000)})).status, 413);
    assert.equal((await fetch(base + '/synology/files/not-a-release.spk')).status, 404);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await fixture.cleanup();
  }
});

test('startup refuses a modified or symlinked SPK', async () => {
  const fixture = await prepareRepositoryFixture();
  const directory = await mkdtemp(join(tmpdir(), 'frameleaf-repository-'));
  const target = join(directory, fixture.version, fixture.filename);
  try {
    await mkdir(join(directory, fixture.version));
    const bytes = await readFile(fixture.sourceFile); bytes[0] ^= 1; await writeFile(target, bytes);
    await assert.rejects(createRepositoryHandler({...fixture.options, directory}), /integrity mismatch/);
    await rm(target); await symlink(fixture.sourceFile, target);
    await assert.rejects(createRepositoryHandler({...fixture.options, directory}), /Unexpected SPK/);
  } finally {
    await rm(directory, {recursive: true, force: true});
    await fixture.cleanup();
  }
});

test('custom releases override advertises latest release while serving prior pinned downloads', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'frameleaf-repository-multi-'));
  try {
    const v1Bytes = Buffer.from('spk-release-1');
    const v2Bytes = Buffer.from('spk-release-2-updated');
    await mkdir(join(directory, '0.1.0-16'), {recursive: true});
    await mkdir(join(directory, '0.2.0-1'), {recursive: true});
    await writeFile(join(directory, '0.1.0-16', 'FrameleafManager-noarch-0.1.0-16.spk'), v1Bytes);
    await writeFile(join(directory, '0.2.0-1', 'FrameleafManager-noarch-0.2.0-1.spk'), v2Bytes);

    const customReleases = [
      {
        version: '0.1.0-16',
        filename: 'FrameleafManager-noarch-0.1.0-16.spk',
        size: v1Bytes.length,
        sha256: createHash('sha256').update(v1Bytes).digest('hex'),
      },
      {
        version: '0.2.0-1',
        filename: 'FrameleafManager-noarch-0.2.0-1.spk',
        size: v2Bytes.length,
        sha256: createHash('sha256').update(v2Bytes).digest('hex'),
      },
    ];

    const handler = await createRepositoryHandler({directory, releases: customReleases});
    const server = createServer(async (req, res) => { if (!await handler(req, res)) { res.writeHead(404); res.end(); } });
    server.listen(0, '127.0.0.1'); await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const catalog = await (await fetch(`${base}/synology/packages?arch=r1000nk&major=7&build=72806`)).json();
      assert.equal(catalog.packages.length, 1);
      assert.equal(catalog.packages[0].version, '0.2.0-1');
      assert.equal(catalog.packages[0].link, 'https://frameleaf.app/synology/files/0.2.0-1/FrameleafManager-noarch-0.2.0-1.spk');
      assert.equal(catalog.packages[0].size, v2Bytes.length);

      const priorDownload = await fetch(`${base}/synology/files/0.1.0-16/FrameleafManager-noarch-0.1.0-16.spk`);
      assert.equal(priorDownload.status, 200);
      assert.deepEqual(Buffer.from(await priorDownload.arrayBuffer()), v1Bytes);

      const latestDownload = await fetch(`${base}/synology/files/0.2.0-1/FrameleafManager-noarch-0.2.0-1.spk`);
      assert.equal(latestDownload.status, 200);
      assert.deepEqual(Buffer.from(await latestDownload.arrayBuffer()), v2Bytes);
    } finally {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});
