# Argo CD panel with GlueOps links

The frontend extension that shows the "Context Links" panel (logs, metrics, traces, dashboards, secrets, configuration)
on an application in Argo CD. The links come from
[argo-cd-extention-backend](https://github.com/GlueOps/argo-cd-extention-backend). Without links, the panel stays hidden.

- **Code:** `extensions/otel/src/index.js`
- **Build:** `docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD":/w -w /w node:26-slim ./build.sh` creates `extension.tar.gz`
- **Check a cluster:** `scripts/verify-otel-extension.sh`
- **Install:** [docs-argocd](https://github.com/GlueOps/docs-argocd) sets the version (`otel_extension_version`).

## Release

Run the **Release** workflow on `main` with the new version. For a test version, use a name such as `v0.1.6-rc1`; any branch
works. Don't create the release by hand: releases are immutable, so the file can't be added afterwards.
