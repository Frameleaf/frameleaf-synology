// Execute the CGI against a real TLS endpoint; only DSM identity services are fixtures.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const https = require('node:https');
const { execFileSync, spawn } = require('node:child_process');
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'synology-setup-'));
const password = 'disposable fixture\npassword ☃';
const calls = [];
let server;
(async () => {
  for (const folder of ['ui', 'project', 'bin']) fs.mkdirSync(path.join(directory, folder));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-keyout',
    path.join(directory, 'key.pem'), '-out', path.join(directory, 'project/ca.crt'), '-subj', '/CN=nas.example',
    '-addext', 'subjectAltName=DNS:nas.example'], { stdio: 'ignore' });
  fs.writeFileSync(path.join(directory, 'authenticate.cgi'), '#!/bin/sh\n[ "$HTTP_X_SYNO_TOKEN" = fixture-dsm-csrf ] || exit 0\ncase "$HTTP_COOKIE" in fixture-session=admin) printf owner;; fixture-session=member) printf member;; esac\n', { mode: 0o755 });
  fs.writeFileSync(path.join(directory, 'bin/id'), '#!/bin/sh\ncase "$3" in owner) printf "users administrators\\n";; member) printf "users\\n";; *) exit 1;; esac\n', { mode: 0o755 });
  const source = fs.readFileSync(path.join(__dirname, '../packaging/synology/setup.cgi'), 'utf8');
  fs.writeFileSync(path.join(directory, 'ui/setup.cgi'), source.replace('/usr/syno/synoman/webman/modules/authenticate.cgi', path.join(directory, 'authenticate.cgi')), { mode: 0o755 });
  server = https.createServer({ key: fs.readFileSync(path.join(directory, 'key.pem')), cert: fs.readFileSync(path.join(directory, 'project/ca.crt')) }, async (request, response) => {
    let raw = ''; for await (const chunk of request) raw += chunk;
    calls.push({ url: request.url, headers: request.headers, input: JSON.parse(raw) });
    response.writeHead(201, { 'Content-Type': 'application/json', 'Set-Cookie': '__Host-frameleaf-manager=fixture-session; Secure; HttpOnly; Path=/' });
    response.end(JSON.stringify({ csrf: 'fixture-csrf' }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  fs.writeFileSync(path.join(directory, 'project/.env'), `MANAGER_ORIGIN=https://nas.example:5001\nHOSTNAME=nas.example\nMANAGER_PORT=${server.address().port}\n`);
  fs.mkdirSync(path.join(directory, 'webman/3rdparty'), { recursive: true });
  fs.symlinkSync(path.join(directory, 'ui'), path.join(directory, 'webman/3rdparty/FrameleafManager'));
  const input = JSON.stringify({ name: 'Fixture owner', password }, null, 2);
  const invoke = (overrides = {}, body = input) => new Promise((resolve, reject) => {
    const child = spawn('sh', [path.join(directory, 'webman/3rdparty/FrameleafManager/setup.cgi')], { env: { ...process.env,
      PATH: path.join(directory, 'bin') + path.delimiter + process.env.PATH, NO_PROXY: '*',
      REQUEST_METHOD: 'POST', REQUEST_SCHEME: 'https', REMOTE_ADDR: '192.168.1.20', CONTENT_TYPE: 'application/json',
      CONTENT_LENGTH: String(Buffer.byteLength(body)), HTTP_ORIGIN: 'https://nas.example:5001',
      HTTP_COOKIE: 'fixture-session=admin', HTTP_X_SYNO_TOKEN: 'fixture-dsm-csrf', ...overrides } });
    let output = '', error = '';
    child.stdout.on('data', chunk => output += chunk); child.stderr.on('data', chunk => error += chunk);
    child.on('error', reject); child.on('exit', () => { assert(!error.includes(password)); resolve(output); });
    child.stdin.on('error', () => {}); child.stdin.end(body);
  });
  for (const change of [{ HTTP_X_SYNO_TOKEN: '' }, { HTTP_X_SYNO_TOKEN: 'expired-token' }, { HTTP_COOKIE: '' }, { HTTP_COOKIE: 'fixture-session=expired' }, { HTTP_COOKIE: 'fixture-session=member' },
    { HTTP_ORIGIN: 'https://attacker.example' }, { HTTP_ORIGIN: '' }, { REQUEST_SCHEME: 'http' }, { REMOTE_ADDR: '' }, { REMOTE_ADDR: '192.168.1.20, 10.0.0.1' },
    { REQUEST_METHOD: 'GET' }, { CONTENT_TYPE: 'text/plain' }, { CONTENT_LENGTH: '999999' }]) {
    assert.match(await invoke(change), /^Status: (400|403|405|413|415) /);
    assert.equal(calls.length, 0, 'Refused requests must never reach Manager');
  }
  const extra = JSON.stringify({ name: 'Fixture owner', password, proof: 'a'.repeat(64) });
  for (const body of ['invalid json', '[]', extra, JSON.stringify({ name: 'Fixture owner' }), input + input]) {
    assert.match(await invoke({}, body), /^Status: 400 /); assert.equal(calls.length, 0);
  }
  const result = await invoke({ CONTENT_TYPE: 'application/json; charset=utf-8' });
  assert.match(result, /^Status: 201 /);
  assert(result.includes('Set-Cookie: __Host-frameleaf-manager=fixture-session; Secure; HttpOnly; Path=/'));
  assert(result.includes('"csrf":"fixture-csrf"'));
  assert(!result.includes(password));
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].input, { name: 'Fixture owner', password });
  assert.equal(calls[0].url, '/manager-api/claim');
  assert.equal(calls[0].headers.host, 'nas.example:5001');
  assert.equal(calls[0].headers.origin, 'https://nas.example:5001');
  assert.equal(calls[0].headers['x-forwarded-for'], '192.168.1.20', 'Manager needs the browser address DSM saw to keep setup on the home network');
  assert.equal(calls[0].headers.cookie, undefined, 'DSM cookies must stay in the DSM authentication helper');
  assert.equal(calls[0].headers['x-syno-token'], undefined, 'DSM CSRF tokens must stay in the DSM authentication helper');
  // Alternate configured DSM origins (e.g. DDNS / LAN IP) are accepted while forwarding primary MANAGER_ORIGIN.
  fs.writeFileSync(path.join(directory, 'project/.env'),
    `MANAGER_ORIGIN=https://nas.example:5001\nALLOWED_ORIGINS=https://nas.example:5001,https://nas.synology.me:5001,https://192.168.1.50:5001\nHOSTNAME=nas.example\nMANAGER_PORT=${server.address().port}\n`);
  for (const badOrigin of ['https://attacker.example', 'https://nas.synology.me:5002',
    'https://nas.example:5001,https://nas.synology.me:5001', '', '*']) {
    const refused = await invoke({ HTTP_ORIGIN: badOrigin });
    assert.match(refused, /^Status: 403 /);
    assert(refused.includes('"invalid_origin"'));
    assert.equal(calls.length, 1, 'Unlisted or malformed origin must never reach Manager');
  }
  const altResult = await invoke({ HTTP_ORIGIN: 'https://nas.synology.me:5001' });
  assert.match(altResult, /^Status: 201 /);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].headers.host, 'nas.example:5001');
  assert.equal(calls[1].headers.origin, 'https://nas.example:5001');
  assert.equal(calls[1].headers['x-forwarded-for'], '192.168.1.20');
  assert.equal(calls[1].headers.cookie, undefined);
  assert.equal(calls[1].headers['x-syno-token'], undefined);
  const ipResult = await invoke({ HTTP_ORIGIN: 'https://192.168.1.50:5001' });
  assert.match(ipResult, /^Status: 201 /);
  assert.equal(calls.length, 3);
  assert.equal(calls[2].headers.host, 'nas.example:5001');
  assert.equal(calls[2].headers.origin, 'https://nas.example:5001');
  server.close();
  assert.match(await invoke(), /^Status: 503 /, 'A stopped Manager must fail without disclosing request data');
  fs.rmSync(path.join(directory, 'project/.env'));
  assert.match(await invoke(), /^Status: 503 /, 'A missing package .env must return a clean 503 JSON response');
  console.log('PASS: DSM administrator setup, expired/missing/member sessions refused, origin/allowed-origins/method/body guards, exact name/password body, verified upstream TLS and session-cookie forwarding.');
})().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => { server?.close(); fs.rmSync(directory, { recursive: true, force: true }); });
