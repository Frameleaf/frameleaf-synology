# Frameleaf for Synology

See [native release and Package Center submission](packaging/SUBMISSION.md)
for the official-toolkit build workflow, private SPK publication and submission steps.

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

The approved prototype is the design reference. The implemented inner UI is in
`ui/`, and `dsm/` uses Synology's native desktop window components. Local checks
cover Manager HTTPS authentication inside a frame and SPK lifecycle scripts.
The native UI was compiled locally with the official DSM 7.2 toolkit, and the
generated script/configuration passed the native component and SPK checks.
Physical DSM acceptance remains pending.

Build native UI output with Synology's supported toolkit as described in
`dsm/README.md`. Keep a `source-commit` file alongside the generated output
containing the exact private Git commit used for that build. Package and publish
from a clean, reviewed `main` checkout:

```sh
FRAMELEAF_APP_SOURCE=/path/to/frameleaf-app node packaging/release.cjs \
  /path/to/authenticated/manager-manifest.json /path/to/generated-sdk-ui 0.1.0-1
```

The release command verifies private repository ownership, exact source, SDK
output and signed Manager provenance before creating a private Synology release.
It never releases the inherited direct-stack package in `packaging/legacy/`.

Additional local checks:

```sh
npm run test:manager
export FRAMELEAF_APP_SOURCE=/path/to/frameleaf-app
npm ci --prefix "$FRAMELEAF_APP_SOURCE/manager" --ignore-scripts
NODE_PATH="$FRAMELEAF_APP_SOURCE/manager/node_modules" npm run test:packaging
```

The SPK scripts also check for DSM's built-in jq. When using the published
Manager image as the local test runtime, add that host-tool fixture separately:

```sh
docker build -f test/Dockerfile.dsm -t frameleaf-synology-dsm-fixture:local .
MANAGER_TEST_IMAGE=frameleaf-synology-dsm-fixture:local npm run test:packaging
```

These container checks use only newly created disposable folders. The SPK check
labels its synthetic release/SDK fixtures; they are not production receipts.

Private CI runs the Manager runtime and SPK lifecycle checks after the existing
prototype, native component, UI and setup checks. Release contracts and YAML
dependencies come from the app commit pinned in `.github/workflows/prototype.yml`
(Manager 1.2.20); the disposable DSM image extends the published
`frameleaf-manager:latest` image named in `test/Dockerfile.dsm`. These are
separate source and runtime inputs; the contract checkout does not build the
Manager runtime. SPK trust responses and default SDK output remain synthetic
fixtures. CI does not compile the vendor SDK or establish physical DSM acceptance.
