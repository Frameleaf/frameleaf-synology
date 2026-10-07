# Dependencies and assets

- The Frameleaf icon and logo in `prototype/assets` are Frameleaf branding assets
  copied unchanged from the approved Manager design. Frameleaf retains its
  trademark and branding rights.
- Playwright is a development dependency licensed under Apache-2.0. Its browsers
  have their own licenses and are not included in the Synology application.
- Frameleaf Manager and Frameleaf server remain separately distributed components
  from `Frameleaf/frameleaf-app`, whose inherited code is licensed under
  AGPL-3.0. This repository does not relicense or contain their backend code.
- The prototype's DSM desktop illustration and UI are original HTML/CSS/JS.
  Synology and DSM are Synology trademarks; no Synology SDK code is included in
  this prototype.

- `packaging/legacy/` contains the inherited direct-stack SPK builder, lifecycle
  scripts and tests from app commit `35fb03efac21ec7d9e2574d5852eabf369171cb6`.
  This material retains AGPL-3.0 under `packaging/legacy/LICENSE`; the proprietary
  notice at the repository root does not apply to it.
