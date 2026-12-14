# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow semantic versioning
with the pre-1.0 rule that a minor version may break the API (each such version has a
**Migration** section).

## [0.5.1] — 2026-12-14

### Documentation
- `SECURITY.md`: how to report a vulnerability privately (a GitHub private security advisory), what to
  expect and which versions get fixes; both READMEs link it.

## [0.5.0] — 2026-11-29

### Changed (breaking)
- All messages are now in English: refusal reasons (`checkSupportedNode().reason`,
  `unsupportedNodeReason`, `nodeEnvironmentReasons`), the startup refusal line
  (`<label>: startup cancelled — <reason>`, previously Russian), thrown error texts, the
  `nodeEnvironmentReport` line (`… icu 77.1 full) linux/x64, V8 heap 2096 MiB, cgroup 512 MiB, cpus 2`),
  code comments and test names. This is breaking for anyone who matches message text or parses the
  report line; use `ok` and the structured `readNodeEnvironment()` fields instead.

### Migration
- Replace filters or assertions on the old Russian texts (the startup refusal line, the "is not
  within engines.node" reason, the report line) with the new English texts or, better, with `ok` /
  `readNodeEnvironment()`.

## [0.4.2] — 2026-11-21

### Changed
- First public release as `@hoshinotatsuya/node-guard`, MIT; documentation in English and
  Russian; no functional changes.
- Development tooling raised: architecture gates `^0.12.2`, grouped test runner `^0.7.2`.
- CI moved to GitHub Actions; README examples live in `examples/` and are type-checked.

## [0.4.1]

### Fixed
- A refusal text no longer throws on a value without a prototype, with a throwing
  `toString`/`toJSON`, a BigInt or a cycle in the requirements, `facts.openssl` or the checked
  `version`; such input gives its own reason or a clear exception instead of a `TypeError`.

## [0.4.0]

### Added
- `@hoshinotatsuya/node-guard/preload`: the check before the application loads
  (`--require`/`--import`), label from `NODE_GUARD_LABEL`.
- `heapWithinCgroup` requirement; `facts` accept `heapLimitBytes` and `cgroupMemoryBytes`.
- `minOpenssl` with a letter patch (`1.1.1w`); component-wise OpenSSL comparison.

### Fixed
- The cgroup memory limit is read for the process's own cgroup (`/proc/self/cgroup`, smallest
  limit of the cgroup and its ancestors), not the root of `/sys/fs/cgroup`.
- A workspace root without `package.json` (`pnpm-workspace.yaml`, `lerna.json`, `rush.json`) stops
  the manifest search.
- Clear reasons for `devEngines.runtime` without `engines.node` and for prerelease/nightly Node.
- The range parser runs on Node 10 (no `flatMap`).

### Migration
- Nothing required. If your monorepo root is a directory with `pnpm-workspace.yaml` and no
  `package.json` while `engines` is set above it, the check now refuses: set `engines.node` in the
  package or at the workspace root.

## [0.3.1]

### Added
- Environment requirements (`environment`: `minOpenssl`, `fullIcu`, `platforms`, `arches`),
  `nodeEnvironmentReasons`, `readNodeEnvironment`, `detectFullIcu`, `nodeEnvironmentReport`.
- Seeded fuzz comparison with `semver.satisfies`.

### Fixed
- The refusal is not lost when writing to stderr throws (`EAGAIN`, `EPIPE`): exit happens in
  `finally`.

## [0.3.0]

### Changed
- `exports` map: files outside declared entries are not importable; exported dictionaries are
  deeply frozen.

## [0.2.3]

### Fixed
- Runtime files import `fs`/`path` without the `node:` scheme (older Node has no `node:` require);
  the build uses `lib: es2019`, checked by a build-output syntax gate.

## [0.2.0]

### Added
- The full npm semver range syntax; refusal (throw) for empty, unbounded, prerelease and malformed
  ranges; `semver.satisfies` oracle in tests.
- Monorepo-aware manifest search (nearest manifest that sets `engines.node`, stop at workspace and
  repository roots); `checkSupportedNode` without side effects.

### Migration
- Ranges that 0.1 refused as "out of syntax" (`>=24`, `24.x`, `~`) now get a real answer; ranges
  that accept everything (`*`, `>=0`) now throw.

## [0.1.1]

### Fixed
- `>= 24.0.0` (space after the operator) parses; the range is parsed whole before evaluation;
  `^0.x` is refused; a relative `from` is resolved; the refusal is written synchronously.

## [0.1.0]
- First version: `assertSupportedNode`, `satisfiesNodeRange`; build target ES2019.
