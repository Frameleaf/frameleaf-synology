# Native Synology release and Package Center submission

This repository and all native SDK/SPK artifacts remain private. Frameleaf
application 1.0.0, the separately signed Manager component, and the DSM shell's
package version are independent. The shell's version is `package.json` plus a
monotonically increasing DSM build revision, for example `0.1.0-16` after
`0.1.0-15`. A shell version change requires a new package build revision too.

## Build and publish

1. Merge reviewed source and tests into private `main`. Confirm
   `gh repo view frameleaf-internal/frameleaf-synology --json isPrivate` returns true.
2. Publish the separately authenticated Manager component from
   `Frameleaf/frameleaf-app`. Use its exact `manager-vX.Y.Z` tag.
3. Run **Native DSM package** on private `main`, supply the Manager tag and a
   new DSM package version matching `package.json`, and leave `publish=false`
   for the first build. The workflow downloads the official DSM 7.2 toolkit,
   verifies all three archive checksums, pins `pkgscripts-ng` to its exact
   vendor commit, and compiles the native UI with Synology's generator.
4. Review the successful build and private `private-native-dsm-package`
   artifact. It includes the SPK, Manager manifest, actual native UI output
   with its source commit, and checksums. The Manager verifier comes from the
   explicitly pinned public app commit shown in the workflow.
5. Qualify that SPK on DSM **7.2.2-72806 or later**, with Container Manager
   **1432 or later**. Check install/start/stop/restart/upgrade/recovery and
   data-retaining uninstall, the native desktop window, administrator-only
   setup, exact-origin HTTPS/cookies, private storage permissions, and a
   matched backup restore using disposable media. Preserve the exact SPK hash
   and platform versions with those results.
6. When ready to publish internally, rerun the same source/version with
   `publish=true`. The protected production job verifies checksums, source
   binding, repository privacy and unchanged main before creating the private
   `synology-vX.Y.Z-N` release. It refuses an existing release; it never
   overwrites a shipped version. Requalify the final SPK hash if it differs
   from the rehearsal package. No release is automatically submitted to Synology.

For local native compilation, download the three official toolkit archives
into a cache directory and run from a clean committed checkout:

```sh
bash packaging/build-sdk.sh /path/to/toolkit-cache /path/to/new-sdk-output
DSM_SDK_UI=/path/to/new-sdk-output npm test
FRAMELEAF_APP_SOURCE=/path/to/frameleaf-app node packaging/build-spk.cjs \
  /path/to/manager-manifest.json /path/to/new-sdk-output dist/0.1.0-16 0.1.0-16
```

The builder extracts vendor archives only inside a disposable Docker image.
Compilation has no network, host mounts, Docker socket or added capabilities.
It writes the exact checked-out private commit after compiling the current
native source. Never stamp a newer source commit on older SDK output.

## Submit to Synology

Apply at [Synology's developer portal](https://www.synology.com/en-global/support/developer#apply),
following its [Package Center approval guide](https://help.synology.com/developer-guide/publish_package/summit_package_for_approval.html).
Supply the tested SPK and checksum, package/version and supported DSM/architecture
details (`noarch`, with the Manager image supporting amd64 and arm64), product
description, maintainer/support contacts, license/privacy information, icons,
screenshots, installation and recovery instructions, and any review-access
material requested by the portal. Describe Container Manager and Docker socket
requirements accurately. Deliver private materials directly through the portal;
do not turn this repository or its GitHub releases public to share the package.

The portal may request additional materials or changes. Keep the application ID,
submission receipt and accepted listing URL as separate records. A private
GitHub release, an SDK build or a container lifecycle test does not establish
physical DSM acceptance or Package Center approval.
