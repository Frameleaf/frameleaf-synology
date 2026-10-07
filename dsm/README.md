# Native DSM window

This original Vue component uses Synology's documented `v-app-instance` and
`v-app-window` integration, with one administrator-only application. DSM owns
the title bar, taskbar, resize, minimize and close behavior. The inner frame
loads the separately distributed Manager with the private `ui/` assets mounted
read only. Manager authentication occurs inside its own HTTPS origin.

Build this directory with the supported DSM toolkit's `Makefile.js.inc` /
`JSCompress`; the toolkit generates the runtime UI configuration and script.
Do not substitute a manually guessed loader configuration. The SPK builder
requires the generated directory and refuses incomplete output.

Inside the toolkit build environment, run the vendor generator before Make:

```sh
/usr/syno/bin/GenerateModuleFiles.php /source/frameleaf-ui
make -C /source/frameleaf-ui all
make -C /source/frameleaf-ui install INSTALLDIR=/source/compiled-ui
```

The toolkit must have generated `/env.mak`, and its `pkgscripts-ng` tools must
be mounted at their expected path. Local builds were checked with the official
DSM 7.2 base/avoton archives and DSM7.2 toolkit scripts. Check the generated
script, configuration and SPK lifecycle with `DSM_SDK_UI=/path/to/compiled-ui
node test/dsm.cjs` and the same setting on `npm run test:packaging`. The Manager
release responses in the packaging test remain explicit fixtures.

The installer writes `connect.json` with the exact Manager and DSM HTTPS origins.
They must use the same hostname, which preserves Manager's strict session cookie.
Trust the Manager HTTPS certificate in the browser before opening the frame.
The component refuses other hosts, HTTP, credentials and DSM origin aliases.

Reference: [Synology's native UI packaging guide](https://help.synology.com/developer-guide/synology_package/package_tgz/launch_app.html).
Source and browser checks do not establish a successful install or accepted
Package Center listing. Retain exact DSM/Container Manager versions and actual
desktop-window/lifecycle receipts before commercial distribution.
