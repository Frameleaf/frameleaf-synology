# Synology Frameleaf Manager prototype

Open `index.html`, or serve this directory on localhost. There is no build or dependency installation.

This is a visual and interaction prototype only. It makes no network requests to a NAS, Docker, Manager, library, or identity provider. Every reading and operation is fictional. No password, recovery key, or personal media is stored or transmitted. The Frameleaf SVG assets are unchanged copies from the current integration branch.

Review the installed library, first launch, and interrupted import scenarios. Navigation, service selection/logs, start/stop confirmation, mounted-folder selection, setup review, simulated progress/interruption/resume, window close/minimize/reopen, maximize, and desktop menu are interactive.

## Design authority

- User request: Manager in a Synology desktop window, with a more native Synology interface, reviewed before production implementation.
- DSM reference: existing repository screenshot `docs/static/img/synology-container-manager-create-project.png` for window chrome, sidebar, spacing and controls.
- Synology developer documentation: https://help.synology.com/developer-guide/integrate_dsm/desktopapp.html and https://help.synology.com/developer-guide/integrate_dsm/config.html, checked October 7, 2026. The documented URL launcher opens a pop-up. This prototype does not prove an embedded DSM window is supported.
- Manager source: `Frameleaf/frameleaf-app`, integration head `9a66980a77553be5fb2a493ea0d8f3adb4255f03`. Current claim/session security, canonical PG19 storage, source fencing, database-only backups, restore and release authentication guide the presentation.
- Presentation: native DSM white workspace, compact neutral sidebar, blue actions, small-radius buttons, tables, dialogs and window controls. Approved Frameleaf logo/icon retained. User's requested Synology presentation supersedes the standalone Manager dark-first styling for this platform.

## Production work after visual review

1. Publish verified multi-architecture Manager images through the repository's authenticated release process, with an immutable version tag and a moving GHCR `latest` tag. Create the requested GitHub `latest` tag against the exact published source, without implicitly merging draft PR #140 or publishing the entire application.
2. Extend Manager release authentication. Update Synology SPK only in private `frameleaf-internal/frameleaf-synology`; update Unraid Community Apps and TrueNAS Community bootstrap packaging in `Frameleaf/frameleaf-app`. Distributable packages remain pinned to exact digests; the `latest` alias is for discovery.
3. Implement DSM desktop integration and the approved live UI exclusively in private `frameleaf-internal/frameleaf-synology`, consuming the separately distributed Manager API. All DSM source, SPK builds and releases originate there. Allow framing only by the configured DSM HTTPS origin; preserve Manager authentication, host/origin checks and CSRF. Verify certificate trust, session persistence and DSM window behavior on the supported versions.
4. Verify package stop/uninstall ownership of Manager-created sibling services, data retention, upgrade/recovery, and storage permissions on each real platform. Store submissions and acceptance receipts remain separate.

Manager publication and package implementation have not been performed during the prototype phase.
