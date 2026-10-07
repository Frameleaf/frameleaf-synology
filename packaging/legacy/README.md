# Inherited direct-stack Synology packaging

Moved without relicensing from `Frameleaf/frameleaf-app` integration source
`35fb03efac21ec7d9e2574d5852eabf369171cb6`, `packaging/nas/synology`,
`build-spk.cjs` and the existing package lifecycle tests. See `LICENSE` (AGPL-3.0).
This code is historical direct-stack packaging, not the proprietary native
Manager UI. Do not release it as a Manager installer.

Set `FRAMELEAF_APP_SOURCE` to a reviewed app checkout and run:

```sh
node --test packaging/legacy/build.test.cjs
```

Docker Compose is needed for the existing installer timing checks. The original
cases retain paths, staging, failed start and data-retention behavior. Shared
release verification remains in the app checkout; it is not relicensed here.
