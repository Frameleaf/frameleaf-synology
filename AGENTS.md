# Frameleaf Synology product rules

- This repository, `Frameleaf/frameleaf-synology`, is **public** (owner decision
  2026-12-07, FL-1982), so its release workflow runs on GitHub Actions.
- The approved interactive prototype, original native DSM UI, DSM integration,
  Synology package source, SPK builders, tests, and **all DSM/Synology package
  releases** belong here. Build and publish them only from this repository.
- Keep the native Synology application's source here; do not copy it into
  `Frameleaf/frameleaf-app`.
- Unraid and TrueNAS packaging remains in `Frameleaf/frameleaf-app`. Frameleaf
  Manager and the photo server are separate dependencies consumed through their
  versioned, authenticated releases; do not copy their backend or inherited
  copyleft implementation into the proprietary DSM UI.
- Preserve all dependency licenses, notices and source obligations. Repository
  privacy does not change the license of third-party or inherited code.
- Keep the approved prototype under `prototype/` as a runnable design reference.
  Its simulated data and operations must never become production API behavior.
- Use `AJ Taylor <aj@ajtaylor.net>` for author and committer; sign off commits.
  Never commit secrets, customer media, production logs, or local tool state.
- Use one owner per external operation. Space remote state rechecks at least
  seven minutes apart and stop after two unchanged checks. Exact source, tests,
  publication, physical DSM acceptance, and catalog approval are separate claims.
