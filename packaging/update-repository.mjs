import assert from 'node:assert/strict';
import {createHash, randomBytes} from 'node:crypto';
import {lstat, mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises';
import {basename, dirname, join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {VERSION_PATTERN, validateReleases} from './repository.mjs';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const MAX_CHANGELOG_LENGTH = 1024;

const REQUIRED_ASSETS = [
  {source: join(REPO_ROOT, 'packaging', 'synology', 'icons', 'icon_72.png'), targetName: 'icon-72.png'},
  {source: join(REPO_ROOT, 'packaging', 'synology', 'icons', 'icon_256.png'), targetName: 'icon-256.png'},
];

const OPTIONAL_ASSETS = [
  {source: join(REPO_ROOT, 'prototype', '.artifacts', 'overview.png'), targetName: 'overview.png'},
  {source: join(REPO_ROOT, 'prototype', '.artifacts', 'storage.png'), targetName: 'storage.png'},
];

async function writeFileAtomic(targetPath, data) {
  const tmpPath = join(
    dirname(targetPath),
    `.${basename(targetPath)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`
  );
  await writeFile(tmpPath, data);
  try {
    await rename(tmpPath, targetPath);
  } catch (error) {
    await rm(tmpPath, {force: true}).catch(() => {});
    throw error;
  }
}

async function readExistingReleases(manifestPath) {
  let stat;
  try {
    stat = await lstat(manifestPath);
  } catch (error) {
    if (error && error.code === 'ENOENT') return [];
    throw error;
  }
  assert(stat.isFile() && !stat.isSymbolicLink(), 'Refusing symlinked or non-regular releases.json');
  const parsed = JSON.parse(await readFile(manifestPath, 'utf8'));
  const list = Array.isArray(parsed)
    ? parsed
    : (parsed && typeof parsed === 'object' ? parsed.releases : null);
  return validateReleases(list).map(({version, filename, size, sha256, md5, changelog}) => ({
    version,
    filename,
    size,
    sha256,
    ...(md5 ? {md5} : {}),
    ...(changelog ? {changelog} : {}),
  }));
}

async function exportAsset(sourcePath, targetPath, {required}) {
  let srcStat;
  try {
    srcStat = await lstat(sourcePath);
  } catch (error) {
    if (!required && error && error.code === 'ENOENT') return null;
    throw error;
  }
  if (!srcStat.isFile() || srcStat.isSymbolicLink()) {
    if (!required) return null;
    throw new Error(`Required catalog asset is not a regular file: ${sourcePath}`);
  }
  let destStat = null;
  try {
    destStat = await lstat(targetPath);
  } catch (error) {
    if (!error || error.code !== 'ENOENT') throw error;
  }
  if (destStat) {
    assert(destStat.isFile() && !destStat.isSymbolicLink(), `Refusing symlinked asset destination: ${targetPath}`);
  }
  const bytes = await readFile(sourcePath);
  await writeFileAtomic(targetPath, bytes);
  return targetPath;
}

export async function updateRepositoryManifest({spkFile, version, outputDir, changelog}) {
  assert(typeof spkFile === 'string' && spkFile.length > 0, 'spkFile is required');
  assert(typeof version === 'string' && VERSION_PATTERN.test(version), `Invalid release version: ${version}`);
  assert(typeof outputDir === 'string' && outputDir.length > 0, 'outputDir is required');

  let normalizedChangelog;
  if (changelog !== undefined) {
    assert(typeof changelog === 'string', 'changelog must be a string');
    const trimmed = changelog.trim();
    assert(trimmed.length <= MAX_CHANGELOG_LENGTH, `changelog exceeds ${MAX_CHANGELOG_LENGTH} characters`);
    if (trimmed.length > 0) normalizedChangelog = trimmed;
  }

  const spkStat = await lstat(spkFile);
  assert(spkStat.isFile() && !spkStat.isSymbolicLink(), `SPK file must be a regular non-symlink file: ${spkFile}`);
  const bytes = await readFile(spkFile);
  const size = bytes.length;
  assert(Number.isSafeInteger(size) && size > 0, 'SPK file must not be empty');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const md5 = createHash('md5').update(bytes).digest('hex');
  const filename = `FrameleafManager-noarch-${version}.spk`;

  await mkdir(outputDir, {recursive: true});
  const manifestPath = join(outputDir, 'releases.json');
  const existingReleases = await readExistingReleases(manifestPath);

  const existingEntry = existingReleases.find((item) => item.version === version);
  let entry;
  let nextReleases;
  if (existingEntry) {
    if (existingEntry.size !== size || existingEntry.sha256 !== sha256) {
      throw new Error(`Refusing to overwrite published version ${version} with different SPK bytes`);
    }
    entry = existingEntry;
    nextReleases = existingReleases;
  } else {
    entry = {
      version,
      filename,
      size,
      sha256,
      md5,
      ...(normalizedChangelog ? {changelog: normalizedChangelog} : {}),
    };
    nextReleases = [...existingReleases, entry];
  }
  validateReleases(nextReleases);

  const spkDir = join(outputDir, version);
  const spkPath = join(spkDir, filename);
  await mkdir(spkDir, {recursive: true});
  let destStat = null;
  try {
    destStat = await lstat(spkPath);
  } catch (error) {
    if (!error || error.code !== 'ENOENT') throw error;
  }
  if (destStat) {
    if (!destStat.isFile() || destStat.isSymbolicLink()) {
      throw new Error(`Refusing to overwrite symlink or non-regular file at ${spkPath}`);
    }
    const existingBytes = await readFile(spkPath);
    if (!existingBytes.equals(bytes)) {
      throw new Error(`Refusing to overwrite existing SPK at ${spkPath} with different bytes`);
    }
  } else {
    await writeFileAtomic(spkPath, bytes);
  }

  await writeFileAtomic(manifestPath, `${JSON.stringify({releases: nextReleases}, null, 2)}\n`);

  const assetsDir = join(outputDir, 'assets');
  await mkdir(assetsDir, {recursive: true});
  const assets = [];
  for (const asset of REQUIRED_ASSETS) {
    const exported = await exportAsset(asset.source, join(assetsDir, asset.targetName), {required: true});
    if (exported) assets.push(exported);
  }
  for (const asset of OPTIONAL_ASSETS) {
    const exported = await exportAsset(asset.source, join(assetsDir, asset.targetName), {required: false});
    if (exported) assets.push(exported);
  }

  return {entry, manifestPath, spkPath, assets};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [spkFile, version, outputDir, ...changelogParts] = process.argv.slice(2);
  if (!spkFile || !version || !outputDir) {
    console.error('Usage: node packaging/update-repository.mjs <spk-file> <version> <output-dir> [changelog]');
    process.exit(1);
  }
  const changelog = changelogParts.length > 0 ? changelogParts.join(' ') : undefined;
  const result = await updateRepositoryManifest({spkFile, version, outputDir, changelog});
  console.log(JSON.stringify(result, null, 2));
}
