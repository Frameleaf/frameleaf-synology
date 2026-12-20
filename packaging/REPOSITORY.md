# Direct DSM Package Source

Users add `https://frameleaf.app/synology/packages` in **Package Center → Settings → Package Sources**. While `Frameleaf/frameleaf-synology` has been public since 2026-12-07 (FL-1982), distribution staging for the live package source remains controlled: the `repository.mjs` handler runs inside the website's existing Ask HTTP service from a controlled host directory, and staged SPK files never enter the public website repository or image.

## Distribution directory layout

Prepare a controlled distribution directory containing:

```text
repository.mjs
releases.json
assets/icon-72.png
assets/icon-256.png
assets/overview.png
assets/storage.png
0.1.0-16/FrameleafManager-noarch-0.1.0-16.spk
<version>/FrameleafManager-noarch-<version>.spk
```

Copy the handler from `packaging/repository.mjs` and stage qualified releases with `packaging/update-repository.mjs` (or copy the initial pinned SPK from `dist/package-center/0.1.0-16/`). Set the deployment's `SYN_PACKAGE_DIR` to that absolute host directory. The website Compose file mounts it read-only at `/synology`. Route `/synology/packages`, `/synology/files/`, and `/synology/assets/` to the existing service on port 4330, preserving query strings, methods, and the original path. Keep the existing Ask, knowledge, policy, and revocation mounts/routes.

## Manifest-driven catalog (`releases.json`)

`packaging/repository.mjs` supports manifest-driven releases via `releases.json` in the distribution directory, while preserving backward-compatible fallback to its built-in release pin (`0.1.0-16`) when `releases.json` is absent:

- At startup, the handler loads `releases.json` (if present) or falls back to the built-in pin, validates every listed release's exact byte size and SHA-256 against the on-disk SPK, and derives the whole-SPK MD5 for DSM.
- Each entry uses the schema `{ version, filename, size, sha256, md5, changelog }` (matching the `repository-entry.json` artifact emitted by `.github/workflows/release.yml`).
- The latest entry in the list is advertised in the Package Center catalog response, while every prior pinned release remains registered under `/synology/files/<version>/<filename>` as an immutable download so existing links continue to work.
- The handler accepts bounded `application/x-www-form-urlencoded` POSTs and GET/HEAD query parameters. Installation and upgrade wizards remain enabled (`qinst`/`qupgrade` `false`). No package signing or official Synology catalog listing is claimed.

## Supported DSM versions and 64-bit architectures

Only DSM major `7`, build `72806` or later (DSM 7.2.2+), and the release's supported 64-bit architectures receive a catalog entry; unsupported requests receive an empty catalog (`{"packages":[]}`). Supported architecture identifiers include existing Intel/AMD64 and ARMv8 platforms plus expanded DSM 7.2 64-bit targets:

- **x86_64 / Intel / AMD / virtualized:** `x86_64`, `x64`, `amd64`, `apollolake`, `avoton`, `braswell`, `broadwell`, `broadwellnk`, `broadwellnkv2`, `broadwellntb`, `broadwellntbap`, `bromolow`, `cedarview`, `coffeelake`, `denverton`, `epyc7002`, `geminilake`, `geminilakenk`, `grantley`, `kvmcloud`, `kvmx64`, `nextkvmx64`, `purley`, `r1000`, `r1000nk`, `skylaked`, `v1000`, `v1000nk`
- **ARMv8 (64-bit):** `aarch64`, `arm64`, `armv8`, `armada37xx`, `rtd1296`, `rtd1619`, `rtd1619b`

## Staging a new qualified release

Build and qualify a fresh SPK version in this repository, then stage it into the distribution directory with:

```sh
node packaging/update-repository.mjs <spk-file> <version> <dist-dir> [changelog]
```

`update-repository.mjs`:

1. Computes the exact SPK byte size, SHA-256, and MD5 and copies the SPK into `<dist-dir>/<version>/FrameleafManager-noarch-<version>.spk` without overwriting any previously published version.
2. Appends the new entry to `<dist-dir>/releases.json` while retaining all prior pinned versions (seeding from the built-in pin if `releases.json` does not yet exist).
3. Exports the Package Center thumbnail and snapshot PNGs into `<dist-dir>/assets/` (`icon-72.png`, `icon-256.png`, `overview.png`, `storage.png`) for `https://frameleaf.app/synology/assets/`.

After staging, run `node --test test/repository.test.mjs`, then deploy the reviewed distribution directory and restart the service. Never overwrite a published version. Roll back by restoring the preceding `releases.json` (and handler, if changed) and restarting while keeping all published version folders on disk.

## External and physical verification

Before publishing updated website instructions, verify externally over HTTPS: GET and form POST catalog requests with a supported device query, the SPK download byte count/SHA-256/MD5, the `/synology/assets/*.png` thumbnails/snapshots, unsupported-device empty catalogs, existing Ask/health routes, and TLS. Physical acceptance separately requires adding the source on DSM, package discovery, installation, and an actual update. Local HTTP tests do not prove those checks.

Protocol references: [Synology configuration](https://kb.synology.com/en-us/DSM/help/DSM/PkgManApp/configure?version=7), [SynoCommunity's NAS adapter](https://github.com/SynoCommunity/spkrepo/blob/main/spkrepo/views/nas.py) and [catalog shape](https://github.com/SynoCommunity/spkrepo/blob/main/spkrepo/domain/catalog.py).
