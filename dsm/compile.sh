#!/usr/bin/bash
set -e -o pipefail
umask 077
[[ "$SOURCE_COMMIT" =~ ^[a-f0-9]{40}$ ]]
mkdir -p /source/frameleaf-ui /source/compiled-ui
cp -R --preserve=mode,timestamps /inputs/native/. /source/frameleaf-ui/
cd /source/frameleaf-ui
# The vendor initializer probes optional host tools; check the required functions afterwards.
set +e
. /pkgscripts-ng/include/init
Source include/build
set -e
declare -F AskPlatform LoadPlatformRelated SetupDSMBuildNumber GenerateEnvMak > /dev/null
AskPlatform --avoton
LoadPlatformRelated
SetupDSMBuildNumber
# Vendor bin directories are root-owned mode 0555; the generator creates compiler wrapper links.
chmod u+w "$ToolChainBin32" "$ToolChainBin64"
GenerateEnvMak
test "$PLATFORM_ABBR" = avoton
/usr/syno/bin/GenerateModuleFiles.php /source/frameleaf-ui
make -j2 all
make -j2 install INSTALLDIR=/source/compiled-ui
for name in config FrameleafManager.js style.css; do test -s "/source/compiled-ui/$name"; done
printf '%s\n' "$SOURCE_COMMIT" > /source/compiled-ui/source-commit
mkdir /artifact
cp -R --preserve=mode,timestamps /source/compiled-ui/. /artifact/
