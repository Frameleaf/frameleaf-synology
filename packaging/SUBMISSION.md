# Native Synology release and Package Center submission

This repository (`Frameleaf/frameleaf-synology`) has been **public** since
2026-12-07 (owner decision, FL-1982), and its release workflow runs on GitHub
Actions. Exact source, automated tests, GitHub release publication, physical
DSM acceptance, and Synology Package Center catalog approval remain separate
claims. Frameleaf application 1.0.0, the separately signed Manager component,
and the DSM shell's package version are independent. The shell's version is
`package.json` plus a monotonically increasing DSM build revision, for example
`0.1.0-16` after `0.1.0-15`. A shell version change requires a new package
build revision too.

## Build and publish

1. Merge reviewed source and tests into `main`.
2. Publish the separately authenticated Manager component from
   `Frameleaf/frameleaf-app`. Use its exact `manager-vX.Y.Z` tag.
3. Run **Native DSM package** on `main`, supply the Manager tag and a
   new DSM package version matching `package.json`, and leave `publish=false`
   for the first build. The workflow downloads the official DSM 7.2 toolkit,
   verifies all three archive checksums, pins `pkgscripts-ng` to its exact
   vendor commit, and compiles the native UI with Synology's generator.
4. Review the successful build and `private-native-dsm-package` workflow
   artifact. It includes the SPK, `manager-manifest.json`,
   `repository-entry.json`, actual native UI output with its source commit,
   and `SHA256SUMS`. The Manager verifier comes from the explicitly pinned
   `Frameleaf/frameleaf-app` commit shown in the workflow.
5. Qualify that SPK on physical DSM **7.2.2-72806 or later**, with Container
   Manager **1432 or later**, using the checklist below. Preserve the exact
   SPK hash and platform versions with those results.
6. When ready to publish, rerun the same source/version with `publish=true`.
   The protected `production` job verifies `SHA256SUMS`, source commit binding,
   target repository identity, and unchanged `main` before creating the
   `synology-vX.Y.Z-N` GitHub release (uploading the SPK, `SHA256SUMS`,
   `manager-manifest.json`, and `repository-entry.json`). It refuses an
   existing release; it never overwrites a shipped version. Requalify the final
   SPK hash if it differs from the rehearsal package. No release is
   automatically submitted to Synology.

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
It writes the exact checked-out commit after compiling the current native
source. Never stamp a newer source commit on older SDK output.

## Physical DSM 7.2.2+ Qualification Checklist

Record the exact SPK SHA-256, DSM build version, NAS model/architecture, and
Container Manager build alongside every physical qualification run. Every item
below must be verified on real DSM **7.2.2-72806+** hardware (disposable media
only):

- **Lifecycle & storage safety:** Verify install, start, stop, restart,
  in-place upgrade, container/network recovery, administrator-only access
  (`allUsers: false`), exact-origin HTTPS/cookies, private storage permissions,
  and a matched backup restore.
- **Dynamic install, upgrade, and uninstall wizards:**
  - `install_uifile.sh`: Confirm the multi-volume combobox
    (`wizard_primary_volume`) lists all real `/volumeN` volumes, NAS hostname
    and DSM HTTPS port auto-detect from `/etc/synoinfo.conf`, client-side regex
    validation rejects invalid paths/hostnames/ports, and
    `wizard_library_port` (default `2283`) is accepted and persisted.
  - `upgrade_uifile.sh`: Confirm existing `manager.env` settings are preserved
    automatically when `wizard_reconfigure` is left unchecked (`false`), and
    that checking `wizard_reconfigure` updates storage/network/port settings
    and regenerates TLS/nginx/port configuration cleanly.
  - `uninstall_uifile`: Test both `wizard_remove_appdata=false` (preserves
    package config and local TLS certificate for reinstall) and
    `wizard_remove_appdata=true` (removes package `@appdata` config and local
    TLS certificate) and verify original photos, databases, and encrypted
    backups on `/volumeN` are never deleted in either mode.
- **Multi-origin SANs & native DSM desktop window behavior:**
  - Configure `wizard_additional_hosts` (comma-separated DDNS, `.local`, or
    Tailscale hosts) and confirm the generated TLS certificate includes every
    host in its Subject Alternative Names and `connect.json` lists them in
    `allowedOrigins`.
  - Open DSM via an allowed alternate origin and verify the alternate-origin
    notice card (**"Open DSM at the Primary Address"**) renders with a working
    top-level link to the primary origin; open via an unlisted origin and
    verify access is refused with the origin error alert.
  - Verify `launchParam` / `param` deep-linking opens directly to the requested
    allowed `#page=<slug>` view (`overview`, `setup`, `services`, `storage`,
    `server-backup`, `backups`, `updates`, `activity`, `settings`) and ignores
    unknown slugs.
  - Verify viewport clamping on smaller browser viewports (`minWidth: 640`,
    `minHeight: 480`, bounded within `1100x760` and available viewport area).
  - Stop/restart the Manager container while the DSM window is open and verify
    the reconnecting overlay (`frameleaf:manager-reconnecting`) appears,
    retries automatically every 4 seconds (and immediately via **Retry now**),
    and dismisses cleanly on `frameleaf:manager-ready`.
- **Firewall / `port-config` integration:** Confirm `FrameleafManager.sc`
  registers **Frameleaf Photo Library** in **Control Panel → Security →
  Firewall** (built-in application list) with the configured
  `wizard_library_port`, and confirm `synopkghelper update FrameleafManager
  port-config` updates the firewall port definition after an upgrade
  reconfigure.
- **Desktop notifications (`synodsmnotify`) & syslog (`logger`):**
  - Confirm DSM desktop notifications (`synodsmnotify`, backed by
    `ui/texts/<lang>/strings`) are delivered for lifecycle events from
    `notify.sh` plus periodic health/backup/update checks from the
    `pkg-FrameleafManager-notify.timer` / `pkg-FrameleafManager-notify.service`
    systemd units (`watch-notifications.sh`).
  - Confirm `logger -t FrameleafManager` writes lifecycle and notification
    events to standard DSM syslog (third-party packages must not declare
    Synology-exclusive `sysnotify` or `syslog-config` workers in
    `conf/resource`).
- **DSM Help Center & 8-language localization:**
  - Confirm **DSM Help** displays the Frameleaf Manager entry from `helptoc`
    and renders all four HTML help pages (`index.html`, `storage.html`,
    `network.html`, `backups.html`).
  - Switch DSM display language across the 8 shipped locales (`enu`, `ger`,
    `fre`, `jpn`, `cht`, `chs`, `spn`, `nld`) and verify Package Center
    metadata (`INFO`) and UI/notification strings (`ui/texts/<lang>`) render
    without missing keys or encoding corruption.
- **AppArmor & non-root privilege verification:**
  - Inspect kernel/audit logs (`dmesg`, `/var/log/audit/`, and `journalctl`)
    across install, start, stop, restart, upgrade, notification timer runs, and
    uninstall and confirm **zero** AppArmor `DENIED` entries for
    `FrameleafManager`.
  - Confirm `conf/privilege` enforces `"run-as": "package"` under the dedicated
    non-root `FrameleafManager` package user and that runtime processes/files
    respect least-privilege ownership.

## Submit to Synology

Apply at [Synology's developer portal](https://www.synology.com/en-global/support/developer#apply),
following its [Package Center approval guide](https://help.synology.com/developer-guide/publish_package/summit_package_for_approval.html).
Supply the tested SPK and checksum, package/version and supported DSM/architecture
details (`noarch`, with the Manager image supporting amd64 and arm64), product
description, maintainer/support contacts, license/privacy information, icons,
screenshots, installation and recovery instructions, and any review-access
material requested by the portal. Describe Container Manager and Docker socket
requirements accurately. Deliver any confidential review credentials or
private portal materials directly through the portal; never commit them to
Git.

The portal may request additional materials or changes. Keep the application ID,
submission receipt and accepted listing URL as separate records. A GitHub
release, an SDK build or a container lifecycle test does not establish physical
DSM acceptance or Package Center approval.
