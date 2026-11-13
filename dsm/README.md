# Native DSM window

This original Vue component uses Synology's documented `v-app-instance` and
`v-app-window` integration, with one administrator-only application. DSM owns
the title bar, taskbar, resize, minimize and close behavior. The inner frame
loads the separately distributed Manager with the private `ui/` assets mounted
read only. Manager authentication uses the existing DSM HTTPS origin through
the package's `/frameleaf-manager/` route.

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

The installer writes `connect.json` with the exact DSM HTTPS origin for both
Manager and its parent frame. The component refuses different origins, HTTP,
credentials and DSM origin aliases. The browser uses the existing DSM certificate.

Synology's native `web-config` worker owns the package route and removes it when
the package stops. It proxies to a loopback-only Manager port with upstream TLS
verification and forwards only Manager's session cookie. Installer staging
creates a local package CA; installation persists it in package appdata and
mounts it read only. Its `ca.crt` and `ca.key` files are separate from legacy
server certificates. This private trust anchor lasts 100 years and is renewed
under the same key during upgrades when fewer than ten years remain.
CA generation uses an isolated OpenSSL request configuration so DSM defaults
cannot add duplicate extensions or unrelated certificate policy. Manager's
separate server certificate lasts one year. The container checks it daily and
gracefully restarts Manager with a renewed certificate 30 days before expiry,
preserving the server key and durable state. Certificate preparation holds
Manager's existing exclusive lock. DSM's global content security policy remains
enabled. Both install/uninstall and start/stop request an nginx reload.

First-time administrator setup uses `ui/setup.cgi` and DSM's native
`authenticate.cgi` session check, followed by an `administrators` group check.
The setup request includes DSM's native `X-SYNO-TOKEN` CSRF header; it is sent
only to the DSM helper and never forwarded to Manager.
The parser supports DSM's built-in jq 1.5 and keeps request credentials on
stdin, outside process arguments.
CI pins jq 1.5 for these checks; local checks can use the same version on PATH.
It requires HTTPS, the exact DSM Origin, POST and a bounded JSON body. The helper
runs as the package user and uses DSM's built-in curl/jq, and verifies Manager's
upstream TLS before forwarding the new session cookie. Manager creates its
administrator only for a home-network browser, and every DSM request reaches it
from its Docker bridge gateway, so the package tells Manager to trust that
gateway alone for `X-Forwarded-For`; this helper and the nginx route both send
the address DSM saw. The nginx route still refuses `manager-api/claim`: this
helper is the only way to claim Manager. DSM cookies never reach browser JavaScript. Users enter
only their separate Manager name and password.

Package Center and desktop icons use the white tile and existing colored
Frameleaf mark in `ui/assets/frameleaf-app-icon.svg`, also used by the prototype.
The checked-in 64/256px PNGs are raster exports of that vector artwork.

Authentication: [Synology's web authentication guide](https://help.synology.com/developer-guide/integrate_dsm/web_authentication.html).

Reference: [Synology's native UI packaging guide](https://help.synology.com/developer-guide/synology_package/package_tgz/launch_app.html).
Route lifecycle: [Synology's web-config worker](https://help.synology.com/developer-guide/resource_acquisition/web_config.html).
Source and browser checks do not establish a successful install or accepted
Package Center listing. Retain exact DSM/Container Manager versions and actual
desktop-window/lifecycle receipts before commercial distribution.
