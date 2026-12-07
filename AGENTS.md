# Frameleaf Synology product rules

- This repository, `frameleaf-internal/frameleaf-synology`, must remain **private**. Verify
  GitHub reports `isPrivate: true` before any push, release, or CI publication.
- The approved interactive prototype, original native DSM UI, DSM integration,
  Synology package source, SPK builders, tests, and **all DSM/Synology package
  releases** belong here. Build and publish them only from this repository.
- Treat the original native Synology application as Frameleaf's commercial
  product. Do not publish its source or artifacts to public repositories,
  including `Frameleaf/frameleaf-app`, public previews, or public CI artifacts.
  A separate explicit user instruction is required to change this boundary.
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
