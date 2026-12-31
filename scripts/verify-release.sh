#!/bin/bash
# Rebuilds a release from its tag and compares it with the published file, to catch
# a release that CI (or someone else) changed. Run it on a workstation, not in CI.
set -euo pipefail

TAG=${1:-}
REPO=https://github.com/GlueOps/argo-cd-ui-extention
NODE_IMAGE=node:26-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e

[[ "$TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "Usage: $0 v0.4.0" >&2; exit 1; }

cd "$(dirname "$0")/.."
work=$(mktemp -d "$PWD/.verify-XXXXXX")
trap 'rm -rf "$work"' EXIT
mkdir "$work/source" "$work/built" "$work/released"

git fetch --quiet "$REPO" main
main=$(git rev-parse FETCH_HEAD)
git fetch --quiet --no-tags "$REPO" "refs/tags/$TAG"
commit=$(git rev-parse 'FETCH_HEAD^{commit}')
git merge-base --is-ancestor "$commit" "$main" || { echo "FAIL: $TAG is not on main" >&2; exit 1; }

git archive "$commit" | tar -x -C "$work/source"
docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$work/source":/w -w /w "$NODE_IMAGE" ./build.sh >"$work/build.log" 2>&1 ||
  { cat "$work/build.log" >&2; exit 1; }
mkdir "$work/download"
for file in extension.tar.gz checksums.txt; do
  curl -fsSL -o "$work/download/$file" "$REPO/releases/download/$TAG/$file"
done
(cd "$work/download" && sha256sum --check checksums.txt)

tar -xzf "$work/source/extension.tar.gz" -C "$work/built"
tar -xzf "$work/download/extension.tar.gz" -C "$work/released"
# The archives themselves differ, because they contain timestamps.
diff -r "$work/built" "$work/released" || { echo "FAIL: the published files differ from a fresh build" >&2; exit 1; }

echo "OK: $TAG is on main and matches a fresh build."
