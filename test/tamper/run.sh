#!/bin/sh
# Tamper test: runs Blurr's real code against a fake Confluence, storage and AI, and tries to make
# an agent (Rovo or any other) unblur, read or switch off the blur. Run from the app folder: sh test/tamper/run.sh
cd "$(dirname "$0")"
npx esbuild ../../src/index.js --bundle --platform=node --format=esm --outfile=app.mjs --log-level=error \
  --alias:@forge/api=./mocks/api.js --alias:@forge/kvs=./mocks/kvs.js --alias:@forge/llm=./mocks/llm.js \
  --alias:@forge/events=./mocks/events.js --alias:@forge/resolver=./mocks/resolver.js && node tamper.test.mjs 2>&1 | grep -E "^(PASS|FAIL)|passed"
