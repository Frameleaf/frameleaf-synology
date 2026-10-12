# Direct DSM Package Source

Users add `https://frameleaf.app/synology/packages` in Package Center → Settings → Package Sources. The private `repository.mjs` handler runs inside the website's existing Ask HTTP service; its source and SPKs never enter the public website repository or image.

Prepare a private distribution directory containing:

```
repository.mjs
0.1.0-16/FrameleafManager-noarch-0.1.0-16.spk
```

Copy the handler from `packaging/repository.mjs` and the genuine package from `dist/package-center/0.1.0-16/`. Set the deployment's `SYN_PACKAGE_DIR` to that absolute host directory. The website Compose file mounts it read-only at `/synology`. Route both `/synology/packages` and `/synology/files/` to the existing service on port 4330, preserving query strings, methods and the original path. Keep the existing Ask, knowledge, policy and revocation mounts/routes.

The handler validates the exact 81,920-byte package and SHA-256 at startup, derives the whole-SPK MD5 for DSM, and serves only the named immutable download. It accepts bounded form POSTs and GET query parameters. Only DSM major 7, build 72806 or later and the release's 64-bit architecture names are offered; unsupported requests get an empty catalog. Installation and upgrade wizards remain enabled (`qinst`/`qupgrade` false). No package signing or official catalog listing is claimed.

For an update, build and qualify a fresh SPK version in this private repository. Preserve existing versioned download files; update the handler's version, size and SHA-256 to the qualified release, run `node --test test/repository.test.mjs`, then stage and restart the service with the reviewed distribution. Never overwrite a published version. Roll back by restoring the preceding handler and restarting; retain both download versions.

Before publishing the website instructions, verify externally over HTTPS: GET and form POST catalog requests with a supported device query, the SPK download byte count/SHA-256/MD5, unsupported-device empty catalogs, existing Ask/health routes, and TLS. Physical acceptance separately requires adding the source on DSM, package discovery, installation and an actual update. Local HTTP tests do not prove those checks.

Protocol references: [Synology configuration](https://kb.synology.com/en-us/DSM/help/DSM/PkgManApp/configure?version=7), [SynoCommunity's NAS adapter](https://github.com/SynoCommunity/spkrepo/blob/main/spkrepo/views/nas.py) and [catalog shape](https://github.com/SynoCommunity/spkrepo/blob/main/spkrepo/domain/catalog.py).
