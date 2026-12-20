import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {access, mkdtemp, mkdir, readFile, writeFile, rm, symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {createRepositoryHandler, validateReleases} from '../packaging/repository.mjs';
import {updateRepositoryManifest} from '../packaging/update-repository.mjs';

const execFileAsync = promisify(execFile);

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

test('loads releases.json from directory (array and object formats) with custom changelog and multi-release history', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'frameleaf-repository-manifest-'));
  try {
    const v1Bytes = Buffer.from('spk-manifest-v1');
    const v2Bytes = Buffer.from('spk-manifest-v2-latest');
    await mkdir(join(directory, '0.1.0-17'), {recursive: true});
    await mkdir(join(directory, '0.1.0-18'), {recursive: true});
    await writeFile(join(directory, '0.1.0-17', 'FrameleafManager-noarch-0.1.0-17.spk'), v1Bytes);
    await writeFile(join(directory, '0.1.0-18', 'FrameleafManager-noarch-0.1.0-18.spk'), v2Bytes);

    const manifestReleases = [
      {
        version: '0.1.0-17',
        filename: 'FrameleafManager-noarch-0.1.0-17.spk',
        size: v1Bytes.length,
        sha256: createHash('sha256').update(v1Bytes).digest('hex'),
        md5: createHash('md5').update(v1Bytes).digest('hex'),
        changelog: 'Initial manifest release.',
      },
      {
        version: '0.1.0-18',
        filename: 'FrameleafManager-noarch-0.1.0-18.spk',
        size: v2Bytes.length,
        sha256: createHash('sha256').update(v2Bytes).digest('hex'),
        md5: createHash('md5').update(v2Bytes).digest('hex'),
        changelog: '  Added automatic manifest updates and DSM 7.2 polish.  ',
      },
    ];

    // Test both { releases: [...] } and bare [...] JSON formats
    for (const payload of [{releases: manifestReleases}, manifestReleases]) {
      await writeFile(join(directory, 'releases.json'), `${JSON.stringify(payload, null, 2)}\n`);
      const handler = await createRepositoryHandler({directory});
      const server = createServer(async (req, res) => { if (!await handler(req, res)) { res.writeHead(404); res.end(); } });
      server.listen(0, '127.0.0.1'); await once(server, 'listening');
      const base = `http://127.0.0.1:${server.address().port}`;
      try {
        const catalog = await (await fetch(`${base}/synology/packages?arch=x86_64&major=7&build=72806`)).json();
        assert.equal(catalog.packages.length, 1);
        assert.equal(catalog.packages[0].version, '0.1.0-18');
        assert.equal(catalog.packages[0].changelog, 'Added automatic manifest updates and DSM 7.2 polish.');
        assert.equal(catalog.packages[0].md5, manifestReleases[1].md5);

        const oldDownload = await fetch(`${base}/synology/files/0.1.0-17/FrameleafManager-noarch-0.1.0-17.spk`);
        assert.equal(oldDownload.status, 200);
        assert.deepEqual(Buffer.from(await oldDownload.arrayBuffer()), v1Bytes);

        const newDownload = await fetch(`${base}/synology/files/0.1.0-18/FrameleafManager-noarch-0.1.0-18.spk`);
        assert.equal(newDownload.status, 200);
        assert.deepEqual(Buffer.from(await newDownload.arrayBuffer()), v2Bytes);
      } finally {
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
      }
    }
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});

test('refuses symlinked releases.json and rejects invalid or duplicate release entries', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'frameleaf-repository-invalid-'));
  try {
    const validBytes = Buffer.from('valid-spk-payload');
    const validSha = createHash('sha256').update(validBytes).digest('hex');
    const validEntry = {
      version: '0.1.0-20',
      filename: 'FrameleafManager-noarch-0.1.0-20.spk',
      size: validBytes.length,
      sha256: validSha,
    };

    // Symlinked releases.json must be refused
    const realManifest = join(directory, 'external-releases.json');
    await writeFile(realManifest, JSON.stringify({releases: [validEntry]}));
    await symlink(realManifest, join(directory, 'releases.json'));
    await assert.rejects(createRepositoryHandler({directory}), /Unexpected releases\.json/);
    await rm(join(directory, 'releases.json'));

    // Direct validation checks
    assert.throws(() => validateReleases([]), /At least one release/);
    assert.throws(() => validateReleases([{...validEntry, version: '0.1.0-0', filename: 'FrameleafManager-noarch-0.1.0-0.spk'}]), /Invalid release version/);
    assert.throws(() => validateReleases([{...validEntry, version: '../0.1.0-1', filename: 'FrameleafManager-noarch-../0.1.0-1.spk'}]), /Invalid release version/);
    assert.throws(() => validateReleases([{...validEntry, filename: 'OtherPackage-noarch-0.1.0-20.spk'}]), /Invalid release filename/);
    assert.throws(() => validateReleases([{...validEntry, size: 0}]), /Invalid release size/);
    assert.throws(() => validateReleases([{...validEntry, sha256: 'not-a-valid-sha256'}]), /Invalid release sha256/);
    assert.throws(() => validateReleases([{...validEntry, sha256: validSha.toUpperCase()}]), /Invalid release sha256/);
    assert.throws(() => validateReleases([{...validEntry, md5: 'bad-md5'}]), /Invalid release md5/);
    assert.throws(() => validateReleases([{...validEntry, changelog: 'x'.repeat(1025)}]), /exceeds 1024/);
    assert.throws(() => validateReleases([validEntry, {...validEntry}]), /Duplicate release version/);

    // Invalid releases.json on disk is rejected by createRepositoryHandler
    await writeFile(join(directory, 'releases.json'), JSON.stringify({releases: [validEntry, validEntry]}));
    await assert.rejects(createRepositoryHandler({directory}), /Duplicate release version/);
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});

test('updateRepositoryManifest stages multi-release repository, enforces immutability, and exports catalog assets', async () => {
  const workDir = await mkdtemp(join(tmpdir(), 'frameleaf-update-repo-'));
  const outputDir = join(workDir, 'repo');
  const spk21Source = join(workDir, 'source-21.spk');
  const spk21ModifiedSource = join(workDir, 'source-21-modified.spk');
  const spk22Source = join(workDir, 'source-22.spk');
  const spk23Source = join(workDir, 'source-23.spk');
  const spkSymlink = join(workDir, 'source-symlink.spk');
  try {
    const bytes21 = Buffer.from('frameleaf-manager-spk-payload-0.1.0-21');
    const bytes21Modified = Buffer.from('frameleaf-manager-spk-payload-0.1.0-21-tampered');
    const bytes22 = Buffer.from('frameleaf-manager-spk-payload-0.1.0-22-enhanced');
    const bytes23 = Buffer.from('frameleaf-manager-spk-payload-0.1.0-23-cli');
    await writeFile(spk21Source, bytes21);
    await writeFile(spk21ModifiedSource, bytes21Modified);
    await writeFile(spk22Source, bytes22);
    await writeFile(spk23Source, bytes23);
    await symlink(spk21Source, spkSymlink);

    // Refuse symlinked input SPK
    await assert.rejects(
      updateRepositoryManifest({spkFile: spkSymlink, version: '0.1.0-21', outputDir}),
      /regular non-symlink/
    );

    // Stage 0.1.0-21
    const first = await updateRepositoryManifest({
      spkFile: spk21Source,
      version: '0.1.0-21',
      outputDir,
      changelog: 'Initial automated repository release.',
    });
    assert.equal(first.entry.version, '0.1.0-21');
    assert.equal(first.entry.filename, 'FrameleafManager-noarch-0.1.0-21.spk');
    assert.equal(first.entry.size, bytes21.length);
    assert.equal(first.entry.sha256, createHash('sha256').update(bytes21).digest('hex'));
    assert.equal(first.entry.md5, createHash('md5').update(bytes21).digest('hex'));
    assert.equal(first.entry.changelog, 'Initial automated repository release.');
    assert.equal(first.manifestPath, join(outputDir, 'releases.json'));
    assert.equal(first.spkPath, join(outputDir, '0.1.0-21', 'FrameleafManager-noarch-0.1.0-21.spk'));

    // Stage 0.1.0-22
    const second = await updateRepositoryManifest({
      spkFile: spk22Source,
      version: '0.1.0-22',
      outputDir,
      changelog: 'Wave 8 catalog automation and release manifest support.',
    });
    assert.equal(second.entry.version, '0.1.0-22');
    assert.equal(second.entry.changelog, 'Wave 8 catalog automation and release manifest support.');

    // Idempotent re-run with identical bytes succeeds without duplicating releases
    const idempotent = await updateRepositoryManifest({
      spkFile: spk21Source,
      version: '0.1.0-21',
      outputDir,
    });
    assert.equal(idempotent.entry.version, '0.1.0-21');
    assert.equal(idempotent.entry.sha256, first.entry.sha256);
    const manifestJson = JSON.parse(await readFile(join(outputDir, 'releases.json'), 'utf8'));
    assert.equal(manifestJson.releases.length, 2);

    // Reject overwriting 0.1.0-21 with different bytes
    await assert.rejects(
      updateRepositoryManifest({spkFile: spk21ModifiedSource, version: '0.1.0-21', outputDir}),
      /Refusing to overwrite published version 0\.1\.0-21/
    );

    // Verify exported catalog icons match source icons
    const exportedIcon72 = join(outputDir, 'assets', 'icon-72.png');
    const exportedIcon256 = join(outputDir, 'assets', 'icon-256.png');
    assert.ok(second.assets.includes(exportedIcon72));
    assert.ok(second.assets.includes(exportedIcon256));
    const sourceIcon72 = await readFile(fileURLToPath(new URL('../packaging/synology/icons/icon_72.png', import.meta.url)));
    const sourceIcon256 = await readFile(fileURLToPath(new URL('../packaging/synology/icons/icon_256.png', import.meta.url)));
    assert.deepEqual(await readFile(exportedIcon72), sourceIcon72);
    assert.deepEqual(await readFile(exportedIcon256), sourceIcon256);

    // Verify createRepositoryHandler automatically loads releases.json, serves both versions, and advertises 0.1.0-22
    const handler = await createRepositoryHandler({directory: outputDir});
    const server = createServer(async (req, res) => { if (!await handler(req, res)) { res.writeHead(404); res.end(); } });
    server.listen(0, '127.0.0.1'); await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const catalog = await (await fetch(`${base}/synology/packages?arch=x86_64&major=7&build=72806`)).json();
      assert.equal(catalog.packages.length, 1);
      assert.equal(catalog.packages[0].version, '0.1.0-22');
      assert.equal(catalog.packages[0].changelog, 'Wave 8 catalog automation and release manifest support.');
      assert.equal(catalog.packages[0].size, bytes22.length);
      assert.equal(catalog.packages[0].md5, second.entry.md5);

      const dl21 = await fetch(`${base}/synology/files/0.1.0-21/FrameleafManager-noarch-0.1.0-21.spk`);
      assert.equal(dl21.status, 200);
      assert.match(dl21.headers.get('cache-control'), /immutable/);
      assert.deepEqual(Buffer.from(await dl21.arrayBuffer()), bytes21);

      const dl22 = await fetch(`${base}/synology/files/0.1.0-22/FrameleafManager-noarch-0.1.0-22.spk`);
      assert.equal(dl22.status, 200);
      assert.match(dl22.headers.get('cache-control'), /immutable/);
      assert.deepEqual(Buffer.from(await dl22.arrayBuffer()), bytes22);
    } finally {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }

    // Verify CLI entrypoint works and outputs valid JSON summary
    const cliScript = fileURLToPath(new URL('../packaging/update-repository.mjs', import.meta.url));
    const {stdout} = await execFileAsync(process.execPath, [
      cliScript,
      spk23Source,
      '0.1.0-23',
      outputDir,
      'CLI release test.',
    ]);
    const cliSummary = JSON.parse(stdout);
    assert.equal(cliSummary.entry.version, '0.1.0-23');
    assert.equal(cliSummary.entry.changelog, 'CLI release test.');
    const updatedManifest = JSON.parse(await readFile(join(outputDir, 'releases.json'), 'utf8'));
    assert.equal(updatedManifest.releases.length, 3);
  } finally {
    await rm(workDir, {recursive: true, force: true});
  }
});
