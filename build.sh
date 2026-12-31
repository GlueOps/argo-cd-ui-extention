#!/bin/bash
set -e

cd extensions/otel
npm ci
npm run build
cd ../..

rm -rf resources
mkdir -p resources/otel-extension
cp extensions/otel/dist/extensions.js resources/otel-extension/extensions.js
tar -czf extension.tar.gz resources/
rm -rf resources
sha256sum extension.tar.gz > checksums.txt

echo "Built extension.tar.gz and checksums.txt"
tar -tzf extension.tar.gz
