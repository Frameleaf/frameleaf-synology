// Original private Synology product builder; backend release verification stays in frameleaf-app.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { gzipSync } = require('node:zlib');

const ICON_SIZES = [16, 24, 32, 48, 64, 72, 256];

function copyRegularTree(sourceDir, targetDir) {
  const resolvedSource = path.resolve(sourceDir);
  const rootStat = fs.lstatSync(resolvedSource);
  assert(rootStat.isDirectory() && fs.realpathSync(resolvedSource) === resolvedSource,
    `Package directory must be a regular directory without symlinks: ${sourceDir}`);
  fs.mkdirSync(targetDir, { recursive: true });
  for (const entry of fs.readdirSync(resolvedSource).sort()) {
    const src = path.join(resolvedSource, entry);
    const dst = path.join(targetDir, entry);
    const stat = fs.lstatSync(src);
    assert(fs.realpathSync(src) === src, `Package member must not traverse symlinks: ${src}`);
    if (stat.isDirectory()) {
      copyRegularTree(src, dst);
    } else {
      assert(stat.isFile(), `Package member must be a regular file or directory: ${src}`);
      fs.copyFileSync(src, dst);
    }
  }
}

function computeExtractSizeKib(root) {
  let totalKib = 0;
  const visit = (current) => {
    const stat = fs.lstatSync(current);
    assert(stat.isFile() || stat.isDirectory(), 'Package members must be regular files or directories');
    if (stat.isDirectory()) {
      totalKib += 1;
      for (const entry of fs.readdirSync(current).sort()) visit(path.join(current, entry));
    } else {
      totalKib += Math.max(1, Math.ceil(stat.size / 1024));
    }
  };
  visit(root);
  return totalKib;
}

function archive(root, output) {
  const members = [];
  const visit = (name) => {
    const file = path.join(root, name), stat = fs.lstatSync(file);
    assert(stat.isFile() || stat.isDirectory(), 'Package members must be regular files or directories');
    fs.chmodSync(file, stat.isDirectory() || (stat.mode & 0o111) ? 0o755 : 0o644);
    fs.utimesSync(file, 0, 0);
    members.push(name);
    if (stat.isDirectory()) for (const entry of fs.readdirSync(file).sort()) visit(path.posix.join(name, entry));
  };
  visit('.');
  const version = execFileSync('tar', ['--version'], { encoding: 'utf8' });
  const ownership = version.startsWith('bsdtar')
    ? ['--uid', '0', '--gid', '0', '--uname', '', '--gname', '']
    : ['--owner=0', '--group=0', '--numeric-owner'];
  // Use the admitted tar implementation; gzip header timestamps must not vary between builds.
  execFileSync('tar', ['-cf', output, '-C', root, '--format=ustar', '--no-recursion', '-b', '20', ...ownership, ...members],
    { env: { ...process.env, COPYFILE_DISABLE: '1' } });
}

async function buildSpk(manifestFile, sdkUi, output, version, verification = {}) {
  assert.match(version, /^\d+\.\d+\.\d+-[1-9][0-9]*$/);
  const appSource = process.env.FRAMELEAF_APP_SOURCE;
  assert(appSource && path.isAbsolute(appSource), 'Set FRAMELEAF_APP_SOURCE to the separate Manager source checkout');
  const { verifyManagerRelease } = require(path.join(appSource, '.github/verify-manager-release.cjs'));
  const manifest = await verifyManagerRelease(manifestFile, verification);
  const sdkConfig = JSON.parse(fs.readFileSync(path.join(sdkUi, 'config'), 'utf8'));
  const serialized = JSON.stringify(sdkConfig);
  assert(serialized.includes('SYNO.SDS.App.FrameleafManager.Instance') && serialized.includes('FrameleafManager.js'),
    'Supply the generated native UI output from the supported Synology SDK');
  for (const name of ['config', 'FrameleafManager.js', 'style.css']) {
    const file = path.resolve(sdkUi, name);
    assert(fs.lstatSync(file).isFile() && fs.realpathSync(file) === file && fs.statSync(file).size > 0,
      `Invalid generated SDK file: ${name}`);
  }
  assert(serialized.includes('"allUsers":false'), 'The native Manager application must be administrator-only');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'frameleaf-native-spk-'));
  try {
    const stage = path.join(temp, 'stage'), payload = path.join(temp, 'payload');
    fs.mkdirSync(stage); fs.mkdirSync(path.join(payload, 'ui/images'), { recursive: true });
    fs.mkdirSync(path.join(payload, 'project'));
    for (const name of ['config', 'FrameleafManager.js', 'style.css']) fs.copyFileSync(path.join(sdkUi, name), path.join(payload, 'ui', name));
    for (const name of ['index.html', 'manager-helpers.js', 'app.js', 'style.css', 'assets/frameleaf-app-icon.svg', 'assets/frameleaf-logo-light.svg']) {
      const file = path.resolve(__dirname, '../ui', name);
      assert(fs.lstatSync(file).isFile() && fs.realpathSync(file) === file, 'UI assets must be regular files without symlinks');
      const target = path.join(payload, 'manager-ui', name);
      fs.mkdirSync(path.dirname(target), { recursive: true }); fs.copyFileSync(file, target);
    }
    const source = path.join(__dirname, 'synology');
    fs.copyFileSync(path.join(source, 'setup.cgi'), path.join(payload, 'ui/setup.cgi'));
    for (const folder of ['scripts', 'conf', 'WIZARD_UIFILES']) fs.cpSync(path.join(source, folder), path.join(stage, folder), { recursive: true });
    for (const name of ['PACKAGE_ICON.PNG', 'PACKAGE_ICON_256.PNG']) fs.copyFileSync(path.join(source, name), path.join(stage, name));
    fs.copyFileSync(path.join(stage, 'PACKAGE_ICON_256.PNG'), path.join(payload, 'ui/images/icon.png'));
    for (const size of ICON_SIZES) {
      const iconName = `icon_${size}.png`;
      const iconFile = path.resolve(source, 'icons', iconName);
      assert(fs.lstatSync(iconFile).isFile() && fs.realpathSync(iconFile) === iconFile,
        `Icon assets must be regular files without symlinks: ${iconName}`);
      fs.copyFileSync(iconFile, path.join(payload, 'ui/images', iconName));
    }
    copyRegularTree(path.join(source, 'texts'), path.join(payload, 'ui/texts'));
    const helptocFile = path.resolve(source, 'helptoc');
    assert(fs.lstatSync(helptocFile).isFile() && fs.realpathSync(helptocFile) === helptocFile,
      'Help TOC asset must be a regular file without symlinks: helptoc');
    fs.copyFileSync(helptocFile, path.join(payload, 'ui/helptoc'));
    copyRegularTree(path.join(source, 'help'), path.join(payload, 'ui/help'));
    for (const name of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) fs.copyFileSync(path.join(__dirname, '..', name), path.join(stage, name));
    const compose = fs.readFileSync(path.join(source, 'compose.yaml.in'), 'utf8').replace('@MANAGER_REF@', manifest.image);
    assert(!/@[A-Z_]+@/.test(compose));
    fs.writeFileSync(path.join(payload, 'project/compose.yaml'), compose);
    fs.copyFileSync(path.join(source, 'runtime.cjs'), path.join(payload, 'project/runtime.cjs'));
    for (const name of ['FrameleafManager.sc', 'syslog-ng.conf', 'logrotate.conf']) {
      const file = path.resolve(source, name);
      assert(fs.lstatSync(file).isFile() && fs.realpathSync(file) === file,
        `Project assets must be regular files without symlinks: ${name}`);
      fs.copyFileSync(file, path.join(payload, 'project', name));
    }
    fs.writeFileSync(path.join(payload, 'project/manager-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    const extractSize = computeExtractSizeKib(payload);
    const info = fs.readFileSync(path.join(source, 'INFO.in'), 'utf8')
      .replace('@VERSION@', version)
      .replace('@EXTRACTSIZE@', String(extractSize));
    assert(!/(@[A-Z_]+@)/.test(info));
    fs.writeFileSync(path.join(stage, 'INFO'), info);
    const payloadTar = path.join(temp, 'payload.tar');
    archive(payload, payloadTar);
    fs.writeFileSync(path.join(stage, 'package.tgz'), gzipSync(fs.readFileSync(payloadTar), { level: 9 }));
    fs.mkdirSync(output, { recursive: true });
    const file = path.join(output, `FrameleafManager-noarch-${version}.spk`);
    archive(stage, file);
    return file;
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
}
module.exports = { buildSpk };
if (require.main === module) {
  assert(process.argv.length === 6, 'Usage: node packaging/build-spk.cjs manager-manifest.json generated-sdk-ui output-directory version');
  buildSpk(...process.argv.slice(2)).then(file => console.log(file)).catch(error => { console.error(error.message); process.exitCode = 1; });
}
