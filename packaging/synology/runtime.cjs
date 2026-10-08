// Original package bootstrap; run under Manager's flock inside the published image.
const fs = require('node:fs');
const path = require('node:path');
const { X509Certificate, createPrivateKey, randomBytes } = require('node:crypto');
const { isIP } = require('node:net');
const { execFileSync, spawn } = require('node:child_process');
process.umask(0o077);
const host = new URL(process.env.MANAGER_ORIGIN).hostname;
const file = name => path.join(process.env.MANAGER_DATA, name);
const openssl = (...args) => execFileSync('openssl', args, { stdio: ['ignore', 'pipe', 'pipe'] });
for (const name of ['tls.crt', 'tls.key', 'tls.key.tmp', 'tls.crt.tmp', 'tls.csr.tmp']) {
  try { if (!fs.lstatSync(file(name)).isFile()) throw Error('TLS files must be regular files'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}
if (!fs.existsSync(file('tls.key'))) {
  openssl('genpkey', '-algorithm', 'RSA', '-pkeyopt', 'rsa_keygen_bits:3072', '-out', file('tls.key.tmp'));
  fs.renameSync(file('tls.key.tmp'), file('tls.key'));
}
function expiring() {
  try { return Date.parse(new X509Certificate(fs.readFileSync(file('tls.crt'))).validTo) - Date.now() < 30 * 86400000; }
  catch { return true; }
}
let valid = false;
if (fs.existsSync(file('tls.crt')) && !new X509Certificate(fs.readFileSync(file('tls.crt')))
  .checkPrivateKey(createPrivateKey(fs.readFileSync(file('tls.key'))))) throw Error('TLS certificate and key do not match');
try {
  openssl('verify', '-CAfile', '/run/frameleaf-tls/ca.crt', '-verify_hostname', host, '-purpose', 'sslserver', file('tls.crt'));
  valid = new X509Certificate(fs.readFileSync(file('tls.crt'))).checkPrivateKey(createPrivateKey(fs.readFileSync(file('tls.key'))));
} catch {}
if (!valid || expiring()) {
  openssl('req', '-new', '-key', file('tls.key'), '-out', file('tls.csr.tmp'), '-subj', `/CN=${host}`,
    '-addext', `subjectAltName=DNS:${host}${isIP(host) ? ',IP:' + host : ''}`,
    '-addext', 'basicConstraints=critical,CA:FALSE', '-addext', 'extendedKeyUsage=serverAuth',
    '-addext', 'keyUsage=critical,digitalSignature,keyEncipherment');
  openssl('x509', '-req', '-in', file('tls.csr.tmp'), '-CA', '/run/frameleaf-tls/ca.crt',
    '-CAkey', '/run/frameleaf-tls/ca.key', '-set_serial', `0x${openssl('rand', '-hex', '16').toString().trim()}`,
    '-days', '365', '-copy_extensions', 'copy', '-out', file('tls.crt.tmp'));
  openssl('verify', '-CAfile', '/run/frameleaf-tls/ca.crt', '-verify_hostname', host, '-purpose', 'sslserver', file('tls.crt.tmp'));
  fs.renameSync(file('tls.crt.tmp'), file('tls.crt'));
  fs.unlinkSync(file('tls.csr.tmp'));
}
// The package-owned file is pre-created at mode 0600 and mounted individually.
// Updating in place preserves its host owner without granting the container CHOWN.
const setupProof = '/run/frameleaf-setup-proof';
if (!fs.lstatSync(setupProof).isFile() || (fs.statSync(setupProof).mode & 0o777) !== 0o600) throw Error('Unsafe DSM setup proof file');
try { fs.writeFileSync(file('claim-key'), randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' }); }
catch (error) { if (error.code !== 'EEXIST') throw error; }
if (!fs.lstatSync(file('claim-key')).isFile()) throw Error('Unsafe Manager bootstrap file');
const proof = fs.readFileSync(file('claim-key'), 'utf8').trim();
if (!/^[0-9a-f]{64}$/.test(proof)) throw Error('Invalid Manager bootstrap proof');
fs.writeFileSync(setupProof, proof);
// Manager remains a separate executable; its normal shutdown preserves durable recovery.
const manager = spawn('node', ['/app/manager/build/main.js'], { stdio: 'inherit' });
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  manager.kill('SIGTERM');
  // ponytail: use Manager's durable recovery after ten seconds; reload TLS in-process if uninterrupted renewal is required.
  setTimeout(() => manager.kill('SIGKILL'), 10000).unref();
}
const timer = setInterval(() => { if (expiring()) stop(); }, 86400000);
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
manager.on('exit', code => { clearInterval(timer); process.exit(code ?? 1); });
