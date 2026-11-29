// Without the `node:` scheme — see check-supported-node.ts.
// biome-ignore lint/style/useNodejsImportProtocol: the guard runs on an old Node
import { writeSync } from 'fs';

import { checkSupportedNode } from './check-supported-node';
import type { NodeEnvironmentRequirements } from './types/node-environment-requirements.type';

/**
 * A startup refusal of a process on a Node outside the service manifest's `engines.node`: a line
 * to stderr and exit code 1. Called from a side-effect module that the process entry points
 * import FIRST: everything below it does not load at all on an unsuitable Node,
 * and the refusal sounds with its own reason, not as a crash of a random dependency.
 *
 * The check itself is `checkSupportedNode` (without side effects): the manifest is
 * the nearest package.json above `from` in which `engines.node` is set; in a
 * monorepo a package without engines is skipped up to the workspace
 * root. `from` is passed by the PROJECT (the `__dirname` of its module): the package has
 * its own package.json, and a search from its own directory would find
 * `node_modules/@hoshinotatsuya/node-guard/package.json` — the package's engines instead of
 * the service's engines.
 *
 * No manifest found — a refusal: without it the supported version cannot be determined.
 * `label` is the service name in the refusal line (`APP: startup cancelled — …`).
 *
 * The package is built for ES2019: the module must run even on the Node on which
 * it refuses; newer syntax would turn the refusal into a parse error.
 */
export function assertSupportedNode(options: {
  readonly from: string;
  readonly label: string;
  /** Requirements to the environment beyond the version (OpenSSL, full ICU, platform, architecture). */
  readonly environment?: NodeEnvironmentRequirements;
}): void {
  const result = checkSupportedNode(
    options.environment === undefined
      ? { from: options.from }
      : { from: options.from, environment: options.environment },
  );
  if (!result.ok) {
    try {
      // Synchronously: into a pipe (docker without a TTY, systemd) process.stderr writes
      // asynchronously, and process.exit right after could cut the write off.
      writeSync(2, `${options.label}: startup cancelled — ${result.reason}\n`);
    } finally {
      // The write may throw (EAGAIN on a non-blocking stderr, EPIPE on a closed
      // pipe) — the startup refusal is more important than the line about it: exit code 1 in any case.
      process.exit(1);
    }
  }
}
