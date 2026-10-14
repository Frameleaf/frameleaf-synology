import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createRepositoryHandler} from '../packaging/repository.mjs';

test('catalog filters firmware and architecture; immutable download matches catalog checksums', async () => {
  const handler = await createRepositoryHandler();
  const server = createServer(async (req, res) => { if (!await handler(req, res)) { res.writeHead(404); res.end(); } });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const route = '/synology/packages';
    const query = '?arch=x86_64&major=7&minor=2&micro=2&build=72806&language=enu';
    const entry = (await (await fetch(base + route + query)).json()).packages[0];
    assert.equal(entry.package, 'FrameleafManager');
    assert.equal(entry.version, '0.1.0-16');
    assert.equal(entry.qinst, false);
    for (const invalid of ['?arch=armv7&major=7&build=72806', '?arch=aarch64&major=7&build=72805', '?arch=x86_64&major=8&build=90000', '?arch=x86_64&major=7&build=72806junk']) {
      assert.deepEqual((await (await fetch(base + route + invalid)).json()).packages, []);
    }
    for (const arch of ['apollolake', 'rtd1296', 'armada37xx', 'rtd1619b']) {
      assert.deepEqual((await (await fetch(base + route + query.replace('x86_64', arch))).json()).packages, [entry]);
    }
    const post = await fetch(base + route, {method:'POST', headers:{'content-type':'application/x-www-form-urlencoded'}, body:query.slice(1)});
    assert.deepEqual((await post.json()).packages, [entry]);
    const download = await fetch(base + new URL(entry.link).pathname);
    const bytes = Buffer.from(await download.arrayBuffer());
    const {createHash} = await import('node:crypto');
    assert.equal(createHash('md5').update(bytes).digest('hex'), entry.md5);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), '77d73e93e04eda22e0f49a0a228d994bf233ccc897a58de987437aff26330212');
    assert.equal(bytes.length, entry.size);
    assert.match(download.headers.get('cache-control'), /immutable/);
    assert.equal((await fetch(base + new URL(entry.link).pathname, {method:'HEAD'})).headers.get('content-length'), String(bytes.length));
    assert.equal((await fetch(base + route, {method:'DELETE'})).status, 405);
    assert.equal((await fetch(base + route, {method:'POST', headers:{'content-type':'application/x-www-form-urlencoded'}, body:'x'.repeat(9000)})).status, 413);
    assert.equal((await fetch(base + '/synology/files/not-a-release.spk')).status, 404);
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});

test('startup refuses a modified or symlinked SPK', async () => {
  const {mkdtemp, mkdir, readFile, writeFile, rm, symlink} = await import('node:fs/promises');
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  const directory = await mkdtemp(join(tmpdir(), 'frameleaf-repository-'));
  const name = 'FrameleafManager-noarch-0.1.0-16.spk';
  const original = new URL(`../dist/package-center/0.1.0-16/${name}`, import.meta.url);
  const target = join(directory, '0.1.0-16', name);
  try {
    await mkdir(join(directory, '0.1.0-16'));
    const bytes = await readFile(original); bytes[0] ^= 1; await writeFile(target, bytes);
    await assert.rejects(createRepositoryHandler({directory}), /integrity mismatch/);
    await rm(target); await symlink(original.pathname, target);
    await assert.rejects(createRepositoryHandler({directory}), /Unexpected SPK/);
  } finally { await rm(directory, {recursive:true, force:true}); }
});
