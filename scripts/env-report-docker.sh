#!/bin/sh
# The environment report on Linux (base: node:24-bookworm-slim) in a container without a network and with
# a memory cap: cgroup is read, ICU is full, the environment check refuses on
# a foreign architecture with code 1. Requires a build: pnpm build.
#
#   sh scripts/env-report-docker.sh
#
# Exit code 1 — the report or the environment check on Linux is not as expected.
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
IMAGE=${NODE_GUARD_ENV_IMAGE:-node:24-bookworm-slim}
test -f "$ROOT/dist/index.js" || { echo "no $ROOT/dist — run pnpm build first" >&2; exit 2; }
exec docker run --rm --network none --memory 256m --cpus 1 -v "$ROOT:/node-guard:ro" -w /tmp "$IMAGE" node -e '
const g = require("/node-guard/dist/index.js");
const fs = require("fs");
const line = g.nodeEnvironmentReport();
console.log(line);
const failures = [];
if (!/ linux\//.test(line)) failures.push("the platform is not linux");
if (!/cgroup 256 MiB/.test(line)) failures.push("the cgroup cap of 256 MiB was not read");
if (!/icu [0-9.]+ full/.test(line)) failures.push("ICU is not full");
fs.writeFileSync("/tmp/package.json", JSON.stringify({ engines: { node: ">=24" } }));
const ok = g.checkSupportedNode({ from: "/tmp", environment: { platforms: ["linux"], minOpenssl: "3.0", fullIcu: true } });
const wrongArch = g.checkSupportedNode({ from: "/tmp", environment: { arches: ["no-such-arch"] } });
console.log(JSON.stringify({ ok, wrongArch }));
if (!ok.ok) failures.push("the environment check refused on a suitable environment: " + ok.reason);
if (wrongArch.ok) failures.push("a foreign architecture was let through");
if (failures.length) { console.error(failures.join("; ")); process.exit(1); }
'
