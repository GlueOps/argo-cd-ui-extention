# Argo CD panel with GlueOps links

The frontend extension that shows a panel with links (logs, pods, requests, traces, secrets, configuration)
on an application in Argo CD. The links come from
[argo-cd-extention-backend](https://github.com/GlueOps/argo-cd-extention-backend). Without links, the panel stays hidden.
Hover over the logo to see the panel's version.

- **Code:** `extensions/otel/src/index.js`
- **Build:** `docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD":/w -w /w node:26-slim ./build.sh` creates `extension.tar.gz`
- **Check a cluster:** `scripts/verify-otel-extension.sh`
- **Install:** [docs-argocd](https://github.com/GlueOps/docs-argocd) installs it. The version and its checksum (`otel_extension_version`, `otel_extension_sha256`) are set in
  [terraform-module-cloud-multy-prerequisites](https://github.com/GlueOps/terraform-module-cloud-multy-prerequisites), and Renovate updates them.

## Release

- **New version:** merge the release pull request that release-please keeps open. It publishes `extension.tar.gz` with the release.
  If the publish job fails, use "Re-run failed jobs". "Re-run all jobs" would skip it.
- **Test version:** run the **Test release** workflow on any branch, with a version such as `v0.1.6-rc1`.
- **Before you merge Renovate's update:** run `scripts/verify-release.sh v0.4.0` with the new version. It rebuilds the release outside CI, compares it
  with the published file and prints the checksum, which must be the one in the pull request.

Don't create a release by hand: releases are immutable, so the file can't be added afterwards.
