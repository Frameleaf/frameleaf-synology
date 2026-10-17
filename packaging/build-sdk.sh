#!/usr/bin/env bash
set -euo pipefail
test "$#" = 2 || { echo 'Usage: bash packaging/build-sdk.sh toolkit-cache new-output-directory' >&2; exit 1; }
root=$(cd "$(dirname "$0")/.." && pwd)
cache=$(cd "$1" && pwd)
output=$2
test ! -e "$output"
test -z "$(git -C "$root" status --porcelain)" || { echo 'Commit SDK source before building' >&2; exit 1; }
source_sha=$(git -C "$root" rev-parse HEAD)
context=$(mktemp -d)
container=
image=
cleanup() {
  if test -n "$container"; then docker rm -f "$container" > /dev/null; fi
  if test -n "$image"; then docker image rm "$image" > /dev/null 2>&1 || true; fi
  rm -rf "$context"
}
trap cleanup EXIT
# Official DSM 7.2 archives; verify before Docker extracts anything.
node - "$cache" <<'JS'
const fs = require('node:fs');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const path = require('node:path');
const expected = {
  'base_env-7.2.txz': 'ff93a4126e4720359b5026efdefc662171b58828825fe63139fce320ada3626e',
  'ds.avoton-7.2.dev.txz': 'bbea0b4fb4137f4c19197ad3013c9004a929c5c93dfc58c55c73eb6a915596ec',
  'ds.avoton-7.2.env.txz': '57d206df9580fd08d6c8b5d8dfa3f9e13250c03d6e5c81d62ccb581b50cb3e42',
};
(async () => {
  for (const [name, digest] of Object.entries(expected)) {
    const hash = crypto.createHash('sha256');
    for await (const chunk of fs.createReadStream(path.join(process.argv[2], name))) hash.update(chunk);
    assert.equal(hash.digest('hex'), digest, `Toolkit archive mismatch: ${name}`);
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
JS
image="frameleaf-synology-sdk:$source_sha-$$"
for name in base_env-7.2.txz ds.avoton-7.2.dev.txz ds.avoton-7.2.env.txz; do
  cp "$cache/$name" "$context/$name"
done
git init -q "$context/pkgscripts-ng"
git -C "$context/pkgscripts-ng" remote add origin https://github.com/SynologyOpenSource/pkgscripts-ng.git
git -C "$context/pkgscripts-ng" fetch --depth=1 origin e4a8d54209a31cef21b7636ad58b1b0e86b5b201
git -C "$context/pkgscripts-ng" checkout --detach FETCH_HEAD
rm -rf "$context/pkgscripts-ng/.git"
cp -R "$root/dsm" "$context/native"
cp "$root/dsm/compile.sh" "$context/compile.sh"
cp "$root/dsm/toolkit.Dockerfile" "$context/Dockerfile"
docker build --platform linux/amd64 --network none -t "$image" "$context"
container=$(docker create --platform linux/amd64 --network none --cap-drop ALL \
  --security-opt no-new-privileges --cpus 2 --memory 4g --memory-swap 4g --pids-limit 256 \
  --tmpfs /source:rw,size=512m --tmpfs /tmp:rw,size=256m -e SOURCE_COMMIT="$source_sha" "$image")
docker start -a "$container"
test "$(docker inspect --format '{{.State.ExitCode}}' "$container")" = 0
mkdir -p "$output"
docker cp "$container:/artifact/." "$output/"
test "$(cat "$output/source-commit")" = "$source_sha"
