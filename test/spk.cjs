// Real SPK assembly/lifecycle with synthetic signed-manifest and SDK fixtures.
// This check does not claim that the Synology vendor SDK or a physical NAS ran.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { buildSpk } = require('../packaging/build-spk.cjs');
const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'native-spk-check-')));
const digest = `sha256:${'b'.repeat(64)}`, sourceCommit = 'a'.repeat(40);
const manifest = { schemaVersion: 1, component: 'frameleaf-manager', repository: 'Frameleaf/frameleaf-app',
  tag: 'manager-v0.1.0', sourceCommit, image: `ghcr.io/frameleaf/frameleaf-manager@${digest}`,
  buildRun: 'https://github.com/Frameleaf/frameleaf-app/actions/runs/123',
  architectures: ['amd64', 'arm64'].map(architecture => ({ architecture, sourceCommit,
    repository: 'Frameleaf/frameleaf-app', runId: '123', runAttempt: '1', digest,
    configDigest: digest, archiveSha256: 'c'.repeat(64), rootfsDiffIds: [digest], smoke: 'passed' })) };
const request = async () => ({ head_sha: sourceCommit, head_branch: 'main',
  head_repository: { full_name: manifest.repository }, event: 'workflow_dispatch', status: 'completed',
  conclusion: 'success', path: '.github/workflows/manager.yml', run_attempt: 1 });
const run = (program, args) => {
  assert.equal(program, 'cosign');
  if (args[0] === 'verify') return '[]';
  return JSON.stringify({ payload: Buffer.from(JSON.stringify({
    predicateType: 'https://frameleaf.net/attestations/manager-release/v1',
    subject: [{ name: 'ghcr.io/frameleaf/frameleaf-manager', digest: { sha256: digest.slice(7) } }], predicate: manifest,
  })).toString('base64') });
};
const image = process.env.MANAGER_TEST_IMAGE || 'frameleaf-manager:test';
(async () => {
  const file = path.join(directory, 'manager-manifest.json'), sdk = process.env.DSM_SDK_UI || path.join(directory, 'sdk');
  fs.writeFileSync(file, JSON.stringify(manifest));
  const output = path.join(directory, 'output');
  await assert.rejects(buildSpk(file, sdk, output, '0.1.0-1', { run: () => { throw Error('unsigned'); }, request }), /unsigned/);
  assert(!fs.existsSync(output));
  if (!process.env.DSM_SDK_UI) {
    fs.mkdirSync(sdk);
    fs.writeFileSync(path.join(sdk, 'config'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(__dirname, '../dsm/app.config'), 'utf8')), JSfiles: ['FrameleafManager.js'] }));
    fs.copyFileSync(path.join(__dirname, '../dsm/src/FrameleafManager.js'), path.join(sdk, 'FrameleafManager.js'));
    fs.copyFileSync(path.join(__dirname, '../dsm/style.css'), path.join(sdk, 'style.css'));
  }
  const spk = await buildSpk(file, sdk, output, '0.1.0-1', { run, request });
  const unpack = path.join(directory, 'unpack'); fs.mkdirSync(unpack);
  execFileSync('tar', ['-xf', spk, '-C', unpack]);
  const payload = path.join(unpack, 'payload'); fs.mkdirSync(payload);
  execFileSync('tar', ['-xzf', path.join(unpack, 'package.tgz'), '-C', payload]);
  for (const name of ['PACKAGE_ICON.PNG', 'PACKAGE_ICON_256.PNG']) {
    assert(fs.readFileSync(path.join(unpack, name)).equals(fs.readFileSync(path.join(__dirname, '../packaging/synology', name))));
  }
  assert(fs.readFileSync(path.join(payload, 'ui/images/icon.png')).equals(fs.readFileSync(path.join(unpack, 'PACKAGE_ICON_256.PNG'))));
  assert(fs.statSync(path.join(payload, 'ui/setup.cgi')).mode & 0o111);
  const resources = JSON.parse(fs.readFileSync(path.join(unpack, 'conf/resource'), 'utf8'));
  for (const forbidden of ['csp-rule', 'sysnotify', 'syslog-config']) {
    assert(!Object.prototype.hasOwnProperty.call(resources, forbidden),
      `Third-party packages cannot acquire Synology-exclusive worker: ${forbidden}`);
  }
  assert.deepEqual(Object.keys(resources).sort(), ['docker-project', 'port-config', 'web-config'],
    'conf/resource must only declare third-party-safe DSM workers');
  assert.deepEqual(resources['web-config'], { 'nginx-static-config': { enable: [{ type: 'dsm', relpath: 'project/manager.conf' }] } });
  const info = fs.readFileSync(path.join(unpack, 'INFO'), 'utf8');
  assert(info.includes('dsmuidir="ui"') && info.includes('adminprotocol="https"') && info.includes('instuninst_restart_services="nginx.service"') && info.includes('startstop_restart_services="nginx.service"'));
  const compose = fs.readFileSync(path.join(payload, 'project/compose.yaml'), 'utf8');
  assert(fs.existsSync(path.join(payload, 'project/runtime.cjs')), 'SPK must include automatic local TLS maintenance');
  assert(compose.includes(manifest.image) && compose.includes('MANAGER_FRAME_ORIGIN') && compose.includes('read_only: true'));
  assert(!compose.includes('frameleaf-server') && !compose.includes('latest'));
  assert(compose.includes('cap_add: [CHOWN, DAC_OVERRIDE, FOWNER]') && compose.includes('MANAGER_FOLDER_ROOT: ${FOLDER_ROOTS}'));
  assert.equal(fs.readFileSync(path.join(payload, 'manager-ui/app.js'), 'utf8'), fs.readFileSync(path.join(__dirname, '../ui/app.js'), 'utf8'));
  assert(fs.statSync(path.join(unpack, 'scripts/preinst')).mode & 0o111);
  for (const wizardScript of ['install_uifile.sh', 'upgrade_uifile.sh']) {
    const wizardPath = path.join(unpack, 'WIZARD_UIFILES', wizardScript);
    if (fs.existsSync(wizardPath)) {
      assert.equal(fs.statSync(wizardPath).mode & 0o777, 0o755, `${wizardScript} must be executable (0755)`);
    }
  }
  for (const folder of ['manager-state', 'media', 'databases', 'backups']) fs.mkdirSync(path.join(directory, folder));
  fs.mkdirSync(path.join(directory, '@appdata/FrameleafManager'), { recursive: true });
  const script = `set -eu
unset SYNOPKG_PKGDEST
export SYNOPKG_PKGINST_TEMP_DIR=/volume1/unpack/payload SYNOPKG_PKGVAR=/volume1/@appdata/FrameleafManager SYNOPKG_PKGDEST_VOL=/volume1
export wizard_state=/volume1/manager-state wizard_media=/volume1/media wizard_databases=/volume1/databases wizard_backups=/volume1/backups
export wizard_hostname=nas.example wizard_dsm_port=5001 wizard_manager_port=9443
# Legacy server certificates may be issued by another CA; they are not package trust anchors.
openssl req -x509 -newkey rsa:2048 -nodes -days 365 -keyout /volume1/legacy-ca.key -out /volume1/legacy-ca.crt -subj /CN=legacy-issuer -addext basicConstraints=critical,CA:TRUE 2>/dev/null
openssl req -new -newkey rsa:2048 -nodes -keyout /volume1/@appdata/FrameleafManager/tls.key -out /volume1/legacy.csr -subj /CN=nas.example -addext subjectAltName=DNS:nas.example 2>/dev/null
openssl x509 -req -in /volume1/legacy.csr -CA /volume1/legacy-ca.crt -CAkey /volume1/legacy-ca.key -set_serial 1 -days 365 -copy_extensions copy -out /volume1/@appdata/FrameleafManager/tls.crt 2>/dev/null
legacy_before=$(sha256sum /volume1/@appdata/FrameleafManager/tls.crt /volume1/@appdata/FrameleafManager/tls.key)
# Host OpenSSL defaults must not add their own certificate policy to the package CA.
cat > /volume1/host-openssl.cnf <<'EOF'
[ req ]
distinguished_name = dn
x509_extensions = host_ca
[ dn ]
[ host_ca ]
basicConstraints = CA:TRUE
nameConstraints = critical,excluded;DNS:example
EOF
export OPENSSL_CONF=/volume1/host-openssl.cnf
sh /volume1/unpack/scripts/preinst
openssl req -new -newkey rsa:2048 -nodes -keyout /volume1/fixture-server.key -out /volume1/fixture-server.csr -subj /CN=nas.example -addext subjectAltName=DNS:nas.example 2>/dev/null
openssl x509 -req -in /volume1/fixture-server.csr -CA /volume1/unpack/payload/project/ca.crt -CAkey /volume1/unpack/payload/project/ca.key -set_serial 2 -days 1 -copy_extensions copy -out /volume1/fixture-server.crt 2>/dev/null
openssl verify -CAfile /volume1/unpack/payload/project/ca.crt -verify_hostname nas.example -purpose sslserver /volume1/fixture-server.crt >/dev/null
grep -qx 'UI_HOST=/var/packages/FrameleafManager/target/manager-ui' /volume1/unpack/payload/project/.env
grep -qx 'LIBRARY_PORT=2283' /volume1/unpack/payload/project/retained.env
grep -qx 'LIBRARY_PORT=2283' /volume1/unpack/payload/project/.env
test "$(stat -c %a /volume1/unpack/payload/project/FrameleafManager.sc)" = 644
grep -Fxq '[frameleaf-library]' /volume1/unpack/payload/project/FrameleafManager.sc
grep -Fxq 'title="Frameleaf Photo Library"' /volume1/unpack/payload/project/FrameleafManager.sc
grep -Fxq 'desc="Frameleaf photo library web and mobile access"' /volume1/unpack/payload/project/FrameleafManager.sc
grep -Fxq 'port_forward="yes"' /volume1/unpack/payload/project/FrameleafManager.sc
grep -Fxq 'dst.ports="2283/tcp"' /volume1/unpack/payload/project/FrameleafManager.sc
# Every volume is mapped into Manager at its own path and named as its folder roots, for Server Backup.
grep -qx 'FOLDER_ROOTS=/volume1' /volume1/unpack/payload/project/.env
test "$(grep -c '        target: /volume1$' /volume1/unpack/payload/project/compose.yaml)" = 1
test ! -e /volume1/@appdata/FrameleafManager/manager.env
test ! -e /volume1/@appdata/FrameleafManager/ca.key
export SYNOPKG_PKGDEST=/volume1/unpack/payload
sh /volume1/unpack/scripts/postinst
test "$legacy_before" = "$(sha256sum /volume1/@appdata/FrameleafManager/tls.crt /volume1/@appdata/FrameleafManager/tls.key)"
tls_before=$(sha256sum /volume1/unpack/payload/project/ca.crt /volume1/unpack/payload/project/ca.key)
test "$(stat -c %a /volume1/@appdata/FrameleafManager/ca.key)" = 600
mv /volume1/@appdata/FrameleafManager/ca.key /volume1/@appdata/FrameleafManager/ca.key.saved
ln -s ca.key.saved /volume1/@appdata/FrameleafManager/ca.key
if sh /volume1/unpack/scripts/preinst; then exit 1; fi
rm /volume1/@appdata/FrameleafManager/ca.key
mv /volume1/@appdata/FrameleafManager/ca.key.saved /volume1/@appdata/FrameleafManager/ca.key
# Expired local TLS recovers during upgrade without rotating its validated private key, and postupgrade persists it.
openssl x509 -in /volume1/@appdata/FrameleafManager/ca.crt -signkey /volume1/@appdata/FrameleafManager/ca.key -not_before 20200101000000Z -not_after 20210101000000Z -out /volume1/@appdata/FrameleafManager/ca.expired.crt 2>/dev/null
mv /volume1/@appdata/FrameleafManager/ca.expired.crt /volume1/@appdata/FrameleafManager/ca.crt
if openssl verify -CAfile /volume1/@appdata/FrameleafManager/ca.crt /volume1/@appdata/FrameleafManager/ca.crt >/dev/null 2>&1; then exit 1; fi
sh /volume1/unpack/scripts/preinst
test "$(grep -c '        target: /volume1$' /volume1/unpack/payload/project/compose.yaml)" = 1
openssl x509 -in /volume1/unpack/payload/project/ca.crt -checkend 2592000 -noout >/dev/null
cmp /volume1/unpack/payload/project/ca.key /volume1/@appdata/FrameleafManager/ca.key
sh /volume1/unpack/scripts/postupgrade
openssl x509 -in /volume1/@appdata/FrameleafManager/ca.crt -checkend 2592000 -noout >/dev/null
cmp /volume1/unpack/payload/project/ca.crt /volume1/@appdata/FrameleafManager/ca.crt
# Non-numeric /volume1bak directories must never be mapped as storage volumes.
mkdir -p /volume1bak
chmod 755 /volume1bak
tls_before=$(sha256sum /volume1/unpack/payload/project/ca.crt /volume1/unpack/payload/project/ca.key)
before=$(sha256sum /volume1/unpack/payload/project/.env)
if wizard_manager_port=0 sh /volume1/unpack/scripts/preinst; then exit 1; fi
if wizard_library_port=80 sh /volume1/unpack/scripts/preinst 2>/dev/null; then exit 1; fi
if wizard_library_port=5001 sh /volume1/unpack/scripts/preinst 2>/dev/null; then exit 1; fi
if wizard_library_port=9443 sh /volume1/unpack/scripts/preinst 2>/dev/null; then exit 1; fi
if wizard_media=/volume1/databases sh /volume1/unpack/scripts/preinst; then exit 1; fi
ln -s /volume1/media /volume1/media-link
if wizard_media=/volume1/media-link sh /volume1/unpack/scripts/preinst; then exit 1; fi
test "$before" = "$(sha256sum /volume1/unpack/payload/project/.env)"
sh /volume1/unpack/scripts/preupgrade
unset SYNOPKG_PKGVAR SYNOPKG_PKGDEST
# DSM's package user must validate, without entering, Manager's private state folder.
chmod 755 /volume1
mkdir -p /volume2/manager-state
chmod 700 /volume2/manager-state
sed -i 's|STATE=/volume1/manager-state|STATE=/volume2/manager-state|' /volume1/@appdata/FrameleafManager/manager.env
chown -R node:node /volume1/unpack/payload/project /volume1/unpack/payload/ui /volume1/@appdata/FrameleafManager
SYNOPKG_PKG_STATUS=UPGRADE su -s /bin/sh node -c 'test ! -x /volume2/manager-state && sh /volume1/unpack/scripts/preinst'
# DSM shared folders use mode 0000 + ACLs that deny traversal to the package user during install and upgrade.
mkdir -p /volume2/docker/frameleaf/manager /volume2/docker/frameleaf/databases /volume2/docker/frameleaf/backups /volume2/photo-vault/frameleaf-internal /volume2/open-share/existing /tmp/acl-stage/project /tmp/acl-stage/ui /tmp/acl-appdata
cp /volume1/unpack/payload/project/compose.yaml /tmp/acl-stage/project/compose.yaml
cp /volume1/unpack/payload/ui/config /tmp/acl-stage/ui/config
ln -s /volume2/open-share /volume2/share-link
ln -s /volume2/open-share/existing /volume2/open-share/sub-link
touch /volume2/not-a-dir
chmod 755 /volume2 /volume2/open-share /volume2/open-share/existing
chmod 000 /volume2/docker /volume2/photo-vault
mkdir -p /tmp/acl-bin
cat > /tmp/acl-bin/ls <<'SHIM'
#!/bin/sh
if [ "$2" = /volume2/apparmor-denied ]; then
  echo "ls: cannot access '/volume2/apparmor-denied': Permission denied" >&2
  exit 2
fi
exec /bin/ls "$@"
SHIM
chmod 755 /tmp/acl-bin/ls
chown -R node:node /tmp/acl-stage /tmp/acl-appdata /tmp/acl-bin
su -s /bin/sh node -c '
  set -eu
  test ! -x /volume2/docker && test ! -x /volume2/photo-vault
  export SYNOPKG_PKGINST_TEMP_DIR=/tmp/acl-stage SYNOPKG_PKGVAR=/tmp/acl-appdata SYNOPKG_PKGDEST_VOL=/volume2
  export wizard_state=/volume2/docker/frameleaf/manager wizard_media=/volume2/photo-vault/frameleaf-internal
  export wizard_databases=/volume2/docker/frameleaf/databases wizard_backups=/volume2/docker/frameleaf/backups
  export wizard_hostname=192.168.1.50 wizard_dsm_port=5001 wizard_manager_port=9443
  sh /volume1/unpack/scripts/preinst
  cp /tmp/acl-stage/project/retained.env /tmp/acl-appdata/manager.env
  cp /tmp/acl-stage/project/ca.crt /tmp/acl-appdata/ca.crt
  cp /tmp/acl-stage/project/ca.key /tmp/acl-appdata/ca.key
  SYNOPKG_PKG_STATUS=UPGRADE sh /volume1/unpack/scripts/preinst
  err=$(wizard_media=/volume2/missing-share/sub sh /volume1/unpack/scripts/preinst 2>&1 || true)
  case "$err" in *"Media folder:"*"does not exist"*) ;; *) echo "Expected Media folder missing diagnostic, got: $err" >&2; exit 1 ;; esac
  err=$(wizard_state="" sh /volume1/unpack/scripts/preinst 2>&1 || true)
  case "$err" in *"Manager state folder:"*"value is empty"*) ;; *) echo "Expected empty Manager state folder diagnostic, got: $err" >&2; exit 1 ;; esac
  err=$(wizard_media=/volume2/share-link/existing sh /volume1/unpack/scripts/preinst 2>&1 || true)
  case "$err" in *"Media folder:"*"symbolic link"*) ;; *) echo "Expected symlink diagnostic, got: $err" >&2; exit 1 ;; esac
  err=$(wizard_media=/volume2/not-a-dir/sub sh /volume1/unpack/scripts/preinst 2>&1 || true)
  case "$err" in *"Media folder:"*"not a directory"*) ;; *) echo "Expected non-directory diagnostic, got: $err" >&2; exit 1 ;; esac
  PATH="/tmp/acl-bin:$PATH" wizard_media=/volume2/apparmor-denied/frameleaf sh /volume1/unpack/scripts/preinst
  if wizard_media=/volume2/missing-share/sub sh /volume1/unpack/scripts/preinst 2>/dev/null; then exit 1; fi
  if wizard_media=/volume2/share-link/existing sh /volume1/unpack/scripts/preinst 2>/dev/null; then exit 1; fi
  if wizard_media=/volume2/open-share/missing sh /volume1/unpack/scripts/preinst 2>/dev/null; then exit 1; fi
  if wizard_media=/volume2/open-share/sub-link sh /volume1/unpack/scripts/preinst 2>/dev/null; then exit 1; fi
  if wizard_media=/volume2/not-a-dir/sub sh /volume1/unpack/scripts/preinst 2>/dev/null; then exit 1; fi
  if wizard_backups=/volume2/docker/frameleaf/manager/nested sh /volume1/unpack/scripts/preinst 2>/dev/null; then exit 1; fi
'
test "$tls_before" = "$(sha256sum /volume1/unpack/payload/project/ca.crt /volume1/unpack/payload/project/ca.key)"
test "$legacy_before" = "$(sha256sum /volume1/@appdata/FrameleafManager/tls.crt /volume1/@appdata/FrameleafManager/tls.key)"
test "$(stat -c %a /volume2/manager-state)" = 700
export SYNOPKG_PKGDEST=/volume1/unpack/payload SYNOPKG_PKGVAR=/volume1/@appdata/FrameleafManager
sh /volume1/unpack/scripts/postupgrade
test -d /volume1/media && test -d /volume1/databases && test -d /volume1/manager-state
# Multi-SAN additional hostnames: normalization, deduplication, ALLOWED_ORIGINS, connect.json, and multi-host CA verification.
mkdir -p /tmp/multi-stage/project /tmp/multi-stage/ui /tmp/multi-appdata
cp /volume1/unpack/payload/project/compose.yaml /tmp/multi-stage/project/compose.yaml
cp /volume1/unpack/payload/ui/config /tmp/multi-stage/ui/config
(
  set -eu
  export SYNOPKG_PKGINST_TEMP_DIR=/tmp/multi-stage SYNOPKG_PKGVAR=/tmp/multi-appdata SYNOPKG_PKGDEST_VOL=/volume1
  export wizard_state=/volume1/manager-state wizard_media=/volume1/media wizard_databases=/volume1/databases wizard_backups=/volume1/backups
  export wizard_hostname=nas.example wizard_dsm_port=5001 wizard_manager_port=9443
  export wizard_additional_hosts='NAS.synology.me, 192.168.1.50, nas.example, nas.synology.me'
  export wizard_library_port=2290
  sh /volume1/unpack/scripts/preinst
  grep -qx 'ADDITIONAL_HOSTS=nas.synology.me,192.168.1.50' /tmp/multi-stage/project/retained.env
  grep -qx 'LIBRARY_PORT=2290' /tmp/multi-stage/project/retained.env
  grep -qx 'LIBRARY_PORT=2290' /tmp/multi-stage/project/.env
  test "$(stat -c %a /tmp/multi-stage/project/FrameleafManager.sc)" = 644
  grep -Fxq 'dst.ports="2290/tcp"' /tmp/multi-stage/project/FrameleafManager.sc
  grep -qx 'ALLOWED_ORIGINS=https://nas.example:5001,https://nas.synology.me:5001,https://192.168.1.50:5001' /tmp/multi-stage/project/.env
  test "$(jq -c . /tmp/multi-stage/ui/connect.json)" = '{"managerOrigin":"https://nas.example:5001","dsmOrigin":"https://nas.example:5001","allowedOrigins":["https://nas.example:5001","https://nas.synology.me:5001","https://192.168.1.50:5001"]}'
  openssl verify -CAfile /tmp/multi-stage/project/ca.crt -verify_hostname nas.example /tmp/multi-stage/project/ca.crt >/dev/null
  openssl verify -CAfile /tmp/multi-stage/project/ca.crt -verify_hostname nas.synology.me /tmp/multi-stage/project/ca.crt >/dev/null
  openssl verify -CAfile /tmp/multi-stage/project/ca.crt -verify_hostname 192.168.1.50 /tmp/multi-stage/project/ca.crt >/dev/null
  openssl verify -CAfile /tmp/multi-stage/project/ca.crt -verify_ip 192.168.1.50 /tmp/multi-stage/project/ca.crt >/dev/null
  # Invalid additional hostnames must be rejected cleanly.
  if wizard_additional_hosts='https://bad.example' sh /volume1/unpack/scripts/preinst 2>/dev/null; then exit 1; fi
  if wizard_additional_hosts='bad.example:5001' sh /volume1/unpack/scripts/preinst 2>/dev/null; then exit 1; fi
  if wizard_additional_hosts='a.example,,b.example' sh /volume1/unpack/scripts/preinst 2>/dev/null; then exit 1; fi
  if wizard_additional_hosts='a.example,' sh /volume1/unpack/scripts/preinst 2>/dev/null; then exit 1; fi
  too_many='h1.example,h2.example,h3.example,h4.example,h5.example,h6.example,h7.example,h8.example,h9.example,h10.example,h11.example,h12.example,h13.example,h14.example,h15.example,h16.example,h17.example'
  if wizard_additional_hosts="$too_many" sh /volume1/unpack/scripts/preinst 2>/dev/null; then exit 1; fi
)
# UPGRADE backward compatibility (legacy 7-key manager.env without ADDITIONAL_HOSTS) and wizard_reconfigure=true re-issuing ca.crt under the same ca.key.
mkdir -p /tmp/upg-stage/project /tmp/upg-stage/ui /tmp/upg-appdata
cp /volume1/unpack/payload/project/compose.yaml /tmp/upg-stage/project/compose.yaml
cp /volume1/unpack/payload/ui/config /tmp/upg-stage/ui/config
cat > /tmp/upg-appdata/manager.env <<'LEGACY'
STATE=/volume1/manager-state
MEDIA=/volume1/media
DATABASES=/volume1/databases
BACKUPS=/volume1/backups
HOSTNAME=nas.example
DSM_PORT=5001
MANAGER_PORT=9443
LEGACY
cp /volume1/@appdata/FrameleafManager/ca.crt /tmp/upg-appdata/ca.crt
cp /volume1/@appdata/FrameleafManager/ca.key /tmp/upg-appdata/ca.key
(
  set -eu
  unset wizard_state wizard_media wizard_databases wizard_backups wizard_hostname wizard_dsm_port wizard_manager_port wizard_additional_hosts wizard_library_port wizard_reconfigure
  export SYNOPKG_PKGINST_TEMP_DIR=/tmp/upg-stage SYNOPKG_PKGVAR=/tmp/upg-appdata SYNOPKG_PKGDEST_VOL=/volume1 SYNOPKG_PKG_STATUS=UPGRADE
  # Silent UPGRADE (wizard_reconfigure not true) preserves legacy 7-key retained settings, defaults LIBRARY_PORT to 2283, and leaves CA untouched.
  orig_ca=$(sha256sum /tmp/upg-appdata/ca.crt /tmp/upg-appdata/ca.key)
  wizard_hostname=ignored.example wizard_additional_hosts=ignored2.example wizard_library_port=2299 sh /volume1/unpack/scripts/preinst
  grep -qx 'HOSTNAME=nas.example' /tmp/upg-stage/project/retained.env
  grep -qx 'ADDITIONAL_HOSTS=' /tmp/upg-stage/project/retained.env
  grep -qx 'LIBRARY_PORT=2283' /tmp/upg-stage/project/retained.env
  grep -Fxq 'dst.ports="2283/tcp"' /tmp/upg-stage/project/FrameleafManager.sc
  test "$(sha256sum /tmp/upg-stage/project/ca.crt /tmp/upg-stage/project/ca.key | sed 's|/tmp/upg-stage/project/|/tmp/upg-appdata/|g')" = "$orig_ca"
  # UPGRADE with wizard_reconfigure=true updates primary + additional hosts + library port and re-issues ca.crt under the SAME ca.key.
  wizard_reconfigure=true wizard_hostname=nas-reconf.example wizard_additional_hosts='ddns.synology.me, 10.0.0.5' wizard_library_port=2290 sh /volume1/unpack/scripts/preinst
  grep -qx 'HOSTNAME=nas-reconf.example' /tmp/upg-stage/project/retained.env
  grep -qx 'ADDITIONAL_HOSTS=ddns.synology.me,10.0.0.5' /tmp/upg-stage/project/retained.env
  grep -qx 'LIBRARY_PORT=2290' /tmp/upg-stage/project/retained.env
  grep -Fxq 'dst.ports="2290/tcp"' /tmp/upg-stage/project/FrameleafManager.sc
  grep -qx 'MANAGER_ORIGIN=https://nas-reconf.example:5001' /tmp/upg-stage/project/.env
  grep -qx 'ALLOWED_ORIGINS=https://nas-reconf.example:5001,https://ddns.synology.me:5001,https://10.0.0.5:5001' /tmp/upg-stage/project/.env
  test "$(jq -c . /tmp/upg-stage/ui/connect.json)" = '{"managerOrigin":"https://nas-reconf.example:5001","dsmOrigin":"https://nas-reconf.example:5001","allowedOrigins":["https://nas-reconf.example:5001","https://ddns.synology.me:5001","https://10.0.0.5:5001"]}'
  cmp /tmp/upg-stage/project/ca.key /tmp/upg-appdata/ca.key
  openssl verify -CAfile /tmp/upg-stage/project/ca.crt -verify_hostname nas-reconf.example /tmp/upg-stage/project/ca.crt >/dev/null
  openssl verify -CAfile /tmp/upg-stage/project/ca.crt -verify_hostname ddns.synology.me /tmp/upg-stage/project/ca.crt >/dev/null
  openssl verify -CAfile /tmp/upg-stage/project/ca.crt -verify_hostname 10.0.0.5 /tmp/upg-stage/project/ca.crt >/dev/null
  openssl verify -CAfile /tmp/upg-stage/project/ca.crt -verify_ip 10.0.0.5 /tmp/upg-stage/project/ca.crt >/dev/null
  cat > /tmp/stub-synopkghelper <<'SHIM'
#!/bin/sh
printf '%s\\n' "$*" >> /tmp/synopkghelper.log
SHIM
  chmod 755 /tmp/stub-synopkghelper
  rm -f /tmp/synopkghelper.log
  SYNOPKGHELPER_BIN=/tmp/stub-synopkghelper SYNOPKG_PKGDEST=/tmp/upg-stage sh /volume1/unpack/scripts/postinst
  grep -Fxq 'update FrameleafManager port-config' /tmp/synopkghelper.log
  rm -f /tmp/synopkghelper.log
  SYNOPKGHELPER_BIN=/tmp/stub-synopkghelper SYNOPKG_PKGDEST=/tmp/upg-stage sh /volume1/unpack/scripts/postupgrade
  grep -Fxq 'update FrameleafManager port-config' /tmp/synopkghelper.log
  # UPGRADE with wizard_reconfigure=true and empty wizard_additional_hosts clears ADDITIONAL_HOSTS while preserving LIBRARY_PORT=2290.
  wizard_reconfigure=true wizard_additional_hosts='' sh /volume1/unpack/scripts/preinst
  grep -qx 'HOSTNAME=nas-reconf.example' /tmp/upg-stage/project/retained.env
  grep -qx 'ADDITIONAL_HOSTS=' /tmp/upg-stage/project/retained.env
  grep -qx 'LIBRARY_PORT=2290' /tmp/upg-stage/project/retained.env
  grep -Fxq 'dst.ports="2290/tcp"' /tmp/upg-stage/project/FrameleafManager.sc
  test "$(jq -c . /tmp/upg-stage/ui/connect.json)" = '{"managerOrigin":"https://nas-reconf.example:5001","dsmOrigin":"https://nas-reconf.example:5001","allowedOrigins":["https://nas-reconf.example:5001"]}'
  cmp /tmp/upg-stage/project/ca.key /tmp/upg-appdata/ca.key
  openssl verify -CAfile /tmp/upg-stage/project/ca.crt -verify_hostname nas-reconf.example /tmp/upg-stage/project/ca.crt >/dev/null
)
# start-stop-status prestart & prestop checks with real /volume1 and /volume2 mountpoints.
mkdir -p /tmp/sss-bin /tmp/sss-missing/project
cat > /tmp/sss-bin/systemctl <<'SHIM'
#!/bin/sh
case "$1 $2 $3" in
  "is-active --quiet pkgctl-FrameleafManager.service") exit "\${FRAMELEAF_TEST_UNIT_STATUS:-0}" ;;
  "is-active --quiet pkgctl-ContainerManager.service") exit "\${FRAMELEAF_TEST_CM_STATUS:-0}" ;;
  *) exit 4 ;;
esac
SHIM
chmod 755 /tmp/sss-bin/systemctl
PATH="/tmp/sss-bin:$PATH" FRAMELEAF_TEST_CM_STATUS=0 SYNOPKG_PKGDEST=/volume1/unpack/payload SYNOPKG_TEMP_LOGFILE=/tmp/sss-ok.log sh /volume1/unpack/scripts/start-stop-status prestart
PATH="/tmp/sss-bin:$PATH" SYNOPKG_PKGDEST=/volume1/unpack/payload sh /volume1/unpack/scripts/start-stop-status prestop
if PATH="/tmp/sss-bin:$PATH" FRAMELEAF_TEST_CM_STATUS=3 SYNOPKG_PKGDEST=/volume1/unpack/payload SYNOPKG_TEMP_LOGFILE=/tmp/sss-cm.log sh /volume1/unpack/scripts/start-stop-status prestart; then exit 1; fi
grep -q 'Container Manager' /tmp/sss-cm.log
sed 's|STATE=/volume2/manager-state|STATE=/volume99/manager-state|' /volume1/unpack/payload/project/retained.env > /tmp/sss-missing/project/retained.env
if PATH="/tmp/sss-bin:$PATH" FRAMELEAF_TEST_CM_STATUS=0 SYNOPKG_PKGDEST=/tmp/sss-missing SYNOPKG_TEMP_LOGFILE=/tmp/sss-vol.log sh /volume1/unpack/scripts/start-stop-status prestart; then exit 1; fi
grep -q '/volume99' /tmp/sss-vol.log
# Restore the fixture env owner for host Compose after the package-user upgrade checks.
chown ${process.getuid()}:${process.getgid()} /volume1/unpack/payload/project/.env
cat /volume1/unpack/payload/ui/connect.json`;
  const connection = execFileSync('docker', ['run', '--rm', '--mount', `type=bind,source=${directory},target=/volume1`,
    '--entrypoint', '/bin/sh', image, '-c', script], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.deepEqual(JSON.parse(connection), {
    managerOrigin: 'https://nas.example:5001',
    dsmOrigin: 'https://nas.example:5001',
    allowedOrigins: ['https://nas.example:5001'],
  });
  const proxy = fs.readFileSync(path.join(payload, 'project/manager.conf'), 'utf8');
  assert(proxy.includes('location ^~ /frameleaf-manager/') && proxy.includes('proxy_ssl_verify on;') && proxy.includes('proxy_ssl_name nas.example;'));
  assert(proxy.includes('proxy_http_version 1.1;') && proxy.includes('proxy_buffering off;') && proxy.includes('proxy_read_timeout 300s;') && proxy.includes('proxy_send_timeout 300s;'));
  assert(proxy.includes('proxy_ssl_trusted_certificate /var/packages/FrameleafManager/target/project/ca.crt;'));
  assert(proxy.includes('proxy_set_header Cookie $frameleaf_manager_cookie;') && proxy.includes('__Host-frameleaf-manager=[0-9a-f]{64}'));
  assert.equal(fs.statSync(path.join(payload, 'project/ca.key')).mode & 0o777, 0o600);
  assert(!fs.existsSync(path.join(payload, 'project/setup-proof')));
  assert(proxy.includes('if ($uri ~* "^/frameleaf-manager/manager-api/claim/*$") { return 403; }'), 'Only setup.cgi may claim Manager');
  assert(proxy.includes('proxy_set_header X-Forwarded-For $remote_addr;'), 'Manager must see the browser address DSM saw, never one the browser supplied');
  const published = fs.readFileSync(path.join(payload, 'project/compose.yaml'), 'utf8');
  assert(published.includes('MANAGER_BIND_ADDRESS: 0.0.0.0') && /ports: \['127\.0\.0\.1:\$\{MANAGER_PORT\}:9443'\]/.test(published),
    'The installed library is published on the home network while Manager stays on the NAS loopback');
  console.log('Docker Compose version:', execFileSync('docker', ['compose', 'version', '--short'], { encoding: 'utf8' }).trim());
  const declared = JSON.parse(execFileSync('docker', ['compose', '-f', path.join(payload, 'project/compose.yaml'), 'config', '--no-interpolate', '--format', 'json'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
  const model = JSON.parse(execFileSync('docker', ['compose', '-f', path.join(payload, 'project/compose.yaml'), 'config', '--format', 'json'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
  assert.equal(model.services.manager.user, '0:0', 'DSM must preserve the Manager controller identity instead of substituting the package user');
  assert.equal(model.services.manager.environment.MANAGER_ORIGIN, 'https://nas.example:5001');
  // Server Backup: every volume reaches Manager at its own path, and a restore can put owners back.
  // The upgrade above added /volume2, so the upgraded package maps both volumes.
  assert.equal(model.services.manager.environment.MANAGER_FOLDER_ROOT, '/volume1:/volume2');
  for (const volume of ['/volume1', '/volume2']) {
    assert(model.services.manager.volumes.some(v => v.type === 'bind' && v.source === volume && v.target === volume), volume);
  }
  assert(model.services.manager.cap_add.includes('CHOWN'));
  assert.equal(model.services.manager.ports[0].host_ip, '127.0.0.1');
  assert.deepEqual(model.services.manager.entrypoint.slice(0, 2), ['/bin/sh', '-c']);
  assert(model.services.manager.entrypoint[2].includes('flock --nonblock --no-fork') && model.services.manager.entrypoint[2].includes('node /run/frameleaf-runtime.cjs'));
  const protectedTargets = ['/run/frameleaf-tls/ca.crt', '/run/frameleaf-tls/ca.key'];
  console.log('Rendered security mounts:', JSON.stringify(model.services.manager.volumes.filter(v => protectedTargets.includes(v.target))
    .map(({ type, target, read_only, bind }) => ({ type, target, read_only, bind }))));
  for (const target of protectedTargets) {
    const input = declared.services.manager.volumes.find(v => v.target === target);
    const rendered = model.services.manager.volumes.find(v => v.target === target);
    assert.equal(input?.type, 'bind');
    assert.equal(input.bind?.create_host_path, false, `${target}: source must explicitly refuse host-path creation`);
    assert.equal(rendered?.type, 'bind');
    // Compose omits false JSON booleans; the raw source contract above must still be explicit.
    assert([undefined, false].includes(rendered.bind?.create_host_path), `${target}: host-path creation is enabled`);
    assert.equal(input.read_only, true);
    assert.equal(rendered.read_only, true);
  }
  assert.deepEqual(model.services.manager.cap_add, ['CHOWN', 'DAC_OVERRIDE', 'FOWNER'], 'DSM state folders need access and private-mode changes; CHOWN lets a Server Backup restore put owners back (FL-1697)');
  assert.deepEqual(model.services.manager.cap_drop, ['ALL']);
  assert.deepEqual(model.services.manager.security_opt, ['no-new-privileges:true']);
  // macOS has no DSM systemd; only that external interface is a fixture.
  const bin = path.join(directory, 'bin'); fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'systemctl'),
    '#!/bin/sh\ncase "$1 $2 $3" in\n  "is-active --quiet pkgctl-FrameleafManager.service") exit "${FRAMELEAF_TEST_UNIT_STATUS:-0}" ;;\n  "is-active --quiet pkgctl-ContainerManager.service") exit "${FRAMELEAF_TEST_CM_STATUS:-0}" ;;\n  *) exit 4 ;;\nesac\n',
    { mode: 0o755 });
  const status = value => execFileSync('sh', [path.join(unpack, 'scripts/start-stop-status'), 'status'],
    { env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH, SYNOPKG_PKGDEST: payload, FRAMELEAF_TEST_UNIT_STATUS: value }, stdio: 'ignore' });
  status('0');
  assert.throws(() => status('3'), error => error.status === 3);
  execFileSync('sh', [path.join(unpack, 'scripts/start-stop-status'), 'prestop'],
    { env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH, SYNOPKG_PKGDEST: payload }, stdio: 'ignore' });
  const cmLog = path.join(directory, 'prestart-cm.log');
  assert.throws(() => execFileSync('sh', [path.join(unpack, 'scripts/start-stop-status'), 'prestart'],
    { env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH, SYNOPKG_PKGDEST: payload, SYNOPKG_TEMP_LOGFILE: cmLog, FRAMELEAF_TEST_CM_STATUS: '3' }, stdio: 'ignore' }),
    error => error.status === 1);
  assert(fs.readFileSync(cmLog, 'utf8').includes('Container Manager'), 'prestart must report inactive Container Manager to SYNOPKG_TEMP_LOGFILE');
  const privilege = JSON.parse(fs.readFileSync(path.join(unpack, 'conf/privilege'), 'utf8'));
  assert.deepEqual(privilege, { defaults: { 'run-as': 'package' }, username: 'FrameleafManager' }, 'Unsigned DSM packages must keep every control script unprivileged');
  console.log('PASS: authenticated SPK assembly, native UI ownership, Manager-only pinned image, read-only UI, actual preinst/postinst/upgrade scripts, invalid settings refused and host data preserved. Manager trust responses were explicit fixtures. SDK input: ' + (process.env.DSM_SDK_UI ? 'actual vendor output' : 'synthetic fixture'));
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  try { execFileSync('docker', ['run', '--rm', '--mount', `type=bind,source=${directory},target=/fixture`, '--entrypoint', 'rm', image, '-rf', '/fixture/unpack/payload/project', '/fixture/unpack/payload/ui', '/fixture/@appdata/FrameleafManager'], { stdio: 'ignore' }); } catch {}
  fs.rmSync(directory, { recursive: true, force: true });
});
