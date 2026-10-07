# Frameleaf for Synology

Private source and distribution home for Frameleaf's commercial native Synology
DSM application. The interactive design was approved on October 7, 2026.

## Approved interactive prototype

Open `prototype/index.html` directly, or serve it locally:

```sh
python3 -m http.server 4197 --bind 127.0.0.1 --directory prototype
```

The prototype includes installed, first-launch and interrupted-import scenarios.
All readings and operations are simulated. It makes no NAS or Manager requests.

Run the interaction check:

```sh
npm ci
npx playwright install chromium
npm test
```

## Product and distribution boundary

**All DSM/Synology source, SPK builds and package releases originate from this
private repository.** See [AGENTS.md](AGENTS.md) for the standing rule. GitHub
releases and CI artifacts must remain private until explicitly authorized
commercial distribution is configured. Unraid and TrueNAS stay in
`Frameleaf/frameleaf-app`.

Frameleaf Manager and the photo server remain separately distributed components.
Use authenticated, immutable image digests for installation; `latest` is a
release discovery alias. Preserve dependency licenses and notices.

The approved prototype is the design reference. Native DSM integration, live
Manager operations, package lifecycle and physical-device qualification are
subsequent implementation gates; the prototype alone does not prove them.
