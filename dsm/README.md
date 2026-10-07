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

The installer writes `connect.json` with the exact Manager and DSM HTTPS origins.
They must use the same hostname, which preserves Manager's strict session cookie.
Trust the Manager HTTPS certificate in the browser before opening the frame.
The component refuses other hosts, HTTP, credentials and DSM origin aliases.

Reference: [Synology's native UI packaging guide](https://help.synology.com/developer-guide/synology_package/package_tgz/launch_app.html).
Source and browser checks do not establish a successful install or accepted
Package Center listing. Retain exact DSM/Container Manager versions and actual
desktop-window/lifecycle receipts before commercial distribution.
