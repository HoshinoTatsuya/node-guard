#!/bin/sh
# Отчёт среды на Linux (база: node:24-bookworm-slim) в контейнере без сети с
# потолком памяти: cgroup читается, ICU полный, проверка среды отказывает на
# чужой архитектуре кодом 1. Нужна сборка: pnpm build.
#
#   sh scripts/env-report-docker.sh
#
# Код возврата 1 — отчёт или проверка среды на Linux не такие, как ожидается.
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
IMAGE=${NODE_GUARD_ENV_IMAGE:-node:24-bookworm-slim}
test -f "$ROOT/dist/index.js" || { echo "нет $ROOT/dist — сначала pnpm build" >&2; exit 2; }
exec docker run --rm --network none --memory 256m --cpus 1 -v "$ROOT:/node-guard:ro" -w /tmp "$IMAGE" node -e '
const g = require("/node-guard/dist/index.js");
const fs = require("fs");
const line = g.nodeEnvironmentReport();
console.log(line);
const failures = [];
if (!/ linux\//.test(line)) failures.push("платформа не linux");
if (!/cgroup 256 МиБ/.test(line)) failures.push("потолок cgroup 256 МиБ не прочитан");
if (!/icu [0-9.]+ полный/.test(line)) failures.push("ICU не полный");
fs.writeFileSync("/tmp/package.json", JSON.stringify({ engines: { node: ">=24" } }));
const ok = g.checkSupportedNode({ from: "/tmp", environment: { platforms: ["linux"], minOpenssl: "3.0", fullIcu: true } });
const wrongArch = g.checkSupportedNode({ from: "/tmp", environment: { arches: ["нет-такой"] } });
console.log(JSON.stringify({ ok, wrongArch }));
if (!ok.ok) failures.push("проверка среды отказала на подходящей: " + ok.reason);
if (wrongArch.ok) failures.push("чужая архитектура пропущена");
if (failures.length) { console.error(failures.join("; ")); process.exit(1); }
'
