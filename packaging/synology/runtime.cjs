// Original package bootstrap; run under Manager's flock inside the published image.
const fs = require('node:fs');
const path = require('node:path');
const { X509Certificate, createPrivateKey } = require('node:crypto');
const { isIP } = require('node:net');
const { execFileSync, spawn } = require('node:child_process');
process.umask(0o077);
const host = new URL(process.env.MANAGER_ORIGIN).hostname;
function isValidHost(value) {
  if (typeof value !== 'string' || value.length < 1 || value.length > 253 || /[^A-Za-z0-9.-]/.test(value)) return false;
  const parts = value.split('.');
  let numeric = true;
  for (const part of parts) {
    if (part.length < 1 || part.length > 63 || part.startsWith('-') || part.endsWith('-')) return false;
    if (!/^[0-9]+$/.test(part)) numeric = false;
  }
  if (numeric) {
    if (parts.length !== 4) return false;
    return parts.every(part => Number(part) <= 255 && !/^0[0-9]/.test(part));
  }
  return !/^[0-9]+$/.test(parts[parts.length - 1]);
}
const rawAdditional = (process.env.MANAGER_ADDITIONAL_HOSTS || process.env.ADDITIONAL_HOSTS || '').trim();
const additionalHosts = [];
if (rawAdditional) {
  const segments = rawAdditional.split(',');
  if (segments.length > 16) throw Error('At most 16 additional hostnames are supported');
  for (const segment of segments) {
    const candidate = segment.trim().toLowerCase();
    if (!isValidHost(candidate)) throw Error(`Invalid additional hostname: ${segment}`);
    if (candidate !== host && !additionalHosts.includes(candidate)) additionalHosts.push(candidate);
  }
}
const hosts = [host, ...additionalHosts];
const san = hosts.map(h => `DNS:${h}${isIP(h) === 4 ? ',IP:' + h : ''}`).join(',');
const file = name => path.join(process.env.MANAGER_DATA, name);
const openssl = (...args) => execFileSync('openssl', args, { stdio: ['ignore', 'pipe', 'pipe'] });
function verifyServerCert(certPath) {
  for (const h of hosts) {
    openssl('verify', '-CAfile', '/run/frameleaf-tls/ca.crt', '-verify_hostname', h, '-purpose', 'sslserver', certPath);
    if (isIP(h) === 4) openssl('verify', '-CAfile', '/run/frameleaf-tls/ca.crt', '-verify_ip', h, '-purpose', 'sslserver', certPath);
  }
}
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
  verifyServerCert(file('tls.crt'));
  valid = new X509Certificate(fs.readFileSync(file('tls.crt'))).checkPrivateKey(createPrivateKey(fs.readFileSync(file('tls.key'))));
} catch {}
if (!valid || expiring()) {
  openssl('req', '-new', '-key', file('tls.key'), '-out', file('tls.csr.tmp'), '-subj', `/CN=${host}`,
    '-addext', `subjectAltName=${san}`,
    '-addext', 'basicConstraints=critical,CA:FALSE', '-addext', 'extendedKeyUsage=serverAuth',
    '-addext', 'keyUsage=critical,digitalSignature,keyEncipherment');
  openssl('x509', '-req', '-in', file('tls.csr.tmp'), '-CA', '/run/frameleaf-tls/ca.crt',
    '-CAkey', '/run/frameleaf-tls/ca.key', '-set_serial', `0x${openssl('rand', '-hex', '16').toString().trim()}`,
    '-days', '365', '-copy_extensions', 'copy', '-out', file('tls.crt.tmp'));
  verifyServerCert(file('tls.crt.tmp'));
  fs.renameSync(file('tls.crt.tmp'), file('tls.crt'));
  fs.unlinkSync(file('tls.csr.tmp'));
}
// Manager's port is published on the NAS loopback only, so its bridge gateway is DSM's nginx or setup.cgi.
// Both send the real client address; trusting only that gateway keeps first-run setup to the home network.
const route = fs.readFileSync('/proc/net/route', 'utf8').split('\n').slice(1).map(line => line.trim().split(/\s+/))
  .find(fields => fields[1] === '00000000' && /^[0-9A-Fa-f]{8}$/.test(fields[2] ?? ''));
if (route) process.env.MANAGER_TRUSTED_PROXIES = Buffer.from(route[2], 'hex').reverse().join('.');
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
