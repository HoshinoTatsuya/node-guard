# @hoshinotatsuya/node-guard

[![npm](https://img.shields.io/npm/v/@hoshinotatsuya/node-guard.svg)](https://www.npmjs.com/package/@hoshinotatsuya/node-guard)
[![CI](https://github.com/HoshinoTatsuya/node-guard/actions/workflows/ci.yml/badge.svg)](https://github.com/HoshinoTatsuya/node-guard/actions/workflows/ci.yml)

[Russian version](README.ru.md) · [Changelog](CHANGELOG.md)

Refuses to start a Node.js process whose version is outside the `engines.node` range of **your**
`package.json`, or whose environment does not fit (OpenSSL, full ICU, platform, architecture, V8
heap above the cgroup memory limit) — with one clear line on stderr and exit code 1, before the
rest of the application loads. Also: a one-line environment report for the first log line, and
the strict npm-semver range parser behind it.

**Why.** `engineStrict` and `devEngines.runtime` of pnpm/npm check Node only for what runs
through the package manager. An image `CMD` (`node dist/main.js`), a migrator in compose or a
process manager bypass it: a Node swapped in the image would start production silently, and fail
later with an unrelated error in some dependency.

## Install

```sh
pnpm add @hoshinotatsuya/node-guard
```

No dependencies, no peers. It is a **runtime** dependency of your service.

## Quick start

Set `engines.node` in your `package.json` (for example `">=24.0.0"`) and make this module the first
import of every process entry:

<!-- example: examples/require-supported-node.ts -->
```ts
// src/require-supported-node.ts — imported FIRST by every process entry (main.ts, migrate.ts, worker.ts).
import { assertSupportedNode } from '@hoshinotatsuya/node-guard';

assertSupportedNode({
  // Search for package.json starts from YOUR module; from the package's own directory it would
  // find node_modules/@hoshinotatsuya/node-guard/package.json instead of your engines.
  from: __dirname,
  label: 'api', // refusal: "api: startup cancelled — <reason>" on stderr, exit code 1
  environment: {
    minOpenssl: '3.0.7',
    fullIcu: true,
    platforms: ['linux'],
    arches: ['x64', 'arm64'],
    heapWithinCgroup: true,
  },
});
```

Or, for ES modules (where the whole static import graph is parsed and linked before the first
module runs, so a first import cannot protect against syntax newer than the running Node), preload
it:

```sh
node --require @hoshinotatsuya/node-guard/preload dist/main.js
NODE_GUARD_LABEL=api node --import @hoshinotatsuya/node-guard/preload dist/main.mjs
```

The preload entry searches the manifest from the main script's directory (from the current
directory for `node -e` and the REPL); its label is `NODE_GUARD_LABEL` (default `node`).
`NODE_OPTIONS` also works but propagates to every child `node` process — prefer the flag in the
service's start command.

## API

| Export | Purpose |
|---|---|
| `assertSupportedNode({ from, label, environment? })` | the check plus the refusal: `<label>: startup cancelled — <reason>` written synchronously to fd 2, then `process.exit(1)` (also when the write throws `EAGAIN`/`EPIPE`) |
| `checkSupportedNode({ from, version?, environment?, facts? })` | the same check without side effects: `{ ok: true, manifestPath, range }` or `{ ok: false, reason }`. `version` defaults to `process.versions.node`, `facts` to the current process |
| `@hoshinotatsuya/node-guard/preload` | the check before the application loads (`--require` / `--import`) |
| `nodeEnvironmentReport(environment?)` | one line: `node 24.22.1 (v8 …, openssl 3.0.17, icu 77.1 full) linux/x64, V8 heap 2096 MiB, cgroup 512 MiB, cpus 2` |
| `readNodeEnvironment()` → `NodeEnvironment` | versions, full ICU, platform, arch, V8 heap limit, cgroup memory limit, available cores |
| `nodeEnvironmentReasons(requirements, facts)` | reasons why an environment does not satisfy `NodeEnvironmentRequirements` (empty — satisfied) |
| `readCgroupMemoryLimit(read?)` | memory limit of the process's own cgroup (v2: the smallest `memory.max` of it and its ancestors; v1: `hierarchical_memory_limit`), `null` — no limit or not Linux |
| `detectFullIcu()` | full ICU data, detected by actually formatting a non-English month |
| `satisfiesNodeRange(version, range)` | whether `X.Y.Z` is in the range; throws on a range it cannot parse or that has no bounds |
| `parseNodeRange(range)`, `normalizeNodeRange(range)` | the range as comparator sets with full versions / as a normalized string |
| `unsupportedNodeReason(version, manifestText, manifestPath)` | the reason for one manifest, `null` — supported (for gates) |
| `NODE_RANGE_OPERATOR` | frozen dictionary of comparator operators |

`environment` (`NodeEnvironmentRequirements`), every field optional:

| Field | Refuses when |
|---|---|
| `minOpenssl` (`'3.0'`, `'3.0.7'`, `'1.1.1w'`) | OpenSSL is lower (component-wise comparison) or the build has no crypto |
| `fullIcu: true` | the build has small ICU or no `Intl` (dates would silently format in English) |
| `platforms` (`['linux']`) | `process.platform` is not listed |
| `arches` (`['x64', 'arm64']`) | `process.arch` is not listed (native modules of another architecture crash mid-work) |
| `heapWithinCgroup: true` | the V8 heap limit is above the cgroup memory limit (the GC will not run before the OOM killer); no cgroup limit — satisfied |

An empty list or a malformed `minOpenssl` throws: a typo must not silently disable a requirement.

<!-- example: examples/health.ts -->
```ts
// The same check without side effects — for health endpoints, gates and tests — plus the startup report line.
import { checkSupportedNode, nodeEnvironmentReport } from '@hoshinotatsuya/node-guard';

console.log(nodeEnvironmentReport());
// node 24.22.1 (v8 13.6.233.10, openssl 3.0.17, icu 77.1 full) linux/x64, V8 heap 2096 MiB, cgroup 512 MiB, cpus 2

const check = checkSupportedNode({ from: __dirname, version: '22.11.0' });
if (check.ok) {
  console.log(`engines.node "${check.range}" from ${check.manifestPath} accepts 22.11.0`);
} else {
  console.log(`refused: ${check.reason}`);
}
```

<!-- example: examples/ranges.ts -->
```ts
// The range parser behind the check: full npm semver syntax, strict about what it cannot express.
import { normalizeNodeRange, parseNodeRange, satisfiesNodeRange } from '@hoshinotatsuya/node-guard';

satisfiesNodeRange('24.11.0', '^24.11'); // true
satisfiesNodeRange('25.0.0', '>=24.0.0 <25'); // false
normalizeNodeRange('24.x || >=26'); // '>=24.0.0 <25.0.0 || >=26.0.0'
parseNodeRange('~24.1'); // [[{ operator: '>=', version: [24, 1, 0] }, { operator: '<', version: [24, 2, 0] }]]

try {
  satisfiesNodeRange('24.0.0', '*'); // a range without bounds would accept everything
} catch (error) {
  console.log((error as Error).message);
}
```

### Which manifest is used

The nearest `package.json` above `from` that **sets** `engines.node`; a workspace package without
engines is skipped. The search stops — and refuses — at a manifest that cannot be read or has the
wrong shape, at a workspace root (`workspaces`, `pnpm-workspace.yaml`, `lerna.json`, `rush.json`,
also in a directory without `package.json`) without engines, at a repository root (`.git` directory
or file) without engines, and at the filesystem root. A manifest above your repository belongs to
something else (the home directory, a neighbour project) and never decides. `devEngines.runtime`
alone is not enough (it describes the development environment) — the reason says so.

## Range syntax

The whole npm semver range syntax: `~`/`~>`, `^` (including `^0.x` by semver rules), `x`/`X`/`*`
in any part, partial versions (`24`, `>=24`, `24.11`, `v24.0.0`), hyphen ranges (`18.0.0 - 20.x`),
`||` sets, a space after an operator. For every range it accepts, the answer equals
`semver.satisfies` (an oracle grid of ≈4 700 ranges × 23 versions and a seeded fuzz of 3 000
ranges × 117 versions in the test suite). It **throws** where semver would answer "accepts
everything" or silently "no": an empty range or set (`>=24.0.0 ||`), a set without bounds (`*`,
`x`, `>=0`, `24 || *`), prerelease and build tags in the range, leading zeros, and forms semver only
accepts by accident of its regexes (`>==24`). `>0.0.0` is accepted (it has a bound) and effectively
disables the guard — write a real lower bound.

## Guarantees and limits

- **The build runs on old Node.** The guard must execute on the Node it refuses: output is ES2019,
  imports without the `node:` scheme, no API newer than Node 10 (checked on the build output by a
  syntax and API-name gate). Verified: the built package refuses with its reason and exit 1 on
  Node 16.20.2; Node 10 was verified by emulation (ES2019+ APIs removed), not on a real Node 10.
- Prerelease and nightly Node builds (`25.0.0-pre`, `24.0.0-rc.1`) are refused on purpose, like
  `semver.satisfies` without `includePrerelease`.
- cgroup v1 was verified by a file table only, not on a real v1 host; v2 in containers (Node 24 and
  26, `--cgroupns=host` included).
- `os.availableParallelism()` is used for cores (it respects CPU quotas on Node 24+).
- Refusal reasons and the environment report are in English.

## Failure behaviour

Fail-closed: no manifest, unreadable JSON, `engines` not an object, `engines.node` missing or
unparsable, OpenSSL or ICU undeterminable, a strange value in the requirements (no prototype,
throwing `toString`, BigInt, cycles) — each is a refusal with its own reason, never a pass and never
a `TypeError` instead of the reason.

## Compatibility

- Published for Node.js ≥ 24 (`engines`); the runtime code itself runs on Node 10+ so that it can
  refuse old versions.
- Tested on Node 24 and 26; Linux (containers `node:24/26-bookworm-slim`) and macOS.

## Testing and development

```sh
pnpm install
pnpm run typecheck   # tsc, the ES2018-lib build config, examples/*.ts, README quotes equal examples
pnpm run lint        # biome
pnpm test            # all specs through jest-groups: groups of ≤300 tests, ≤2 workers
pnpm build && pnpm run env:docker   # optional: the environment report in a Linux container (needs Docker)
```

## Security

Report vulnerabilities privately, as described in [SECURITY.md](./SECURITY.md); please do not open a public issue for one.

## License

[MIT](LICENSE) © 2026 Hoshino Tatsuya
