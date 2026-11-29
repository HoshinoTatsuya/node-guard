// Without the `node:` scheme — the guard runs on an old Node too (see check-supported-node.ts).
// biome-ignore lint/style/useNodejsImportProtocol: see the comment above
import { dirname } from 'path';

import { assertSupportedNode } from './assert-supported-node';

/**
 * The preload entry point: `node --require @hoshinotatsuya/node-guard/preload main.js`
 * (or `--import`, or `NODE_OPTIONS`). The check runs BEFORE the application
 * loads. The first import of an entry point does not give that in ES modules: Node parses
 * and links the WHOLE static `import` graph before running the first module, and
 * syntax newer than the old Node anywhere in the graph crashes the process with a SyntaxError
 * before the check (measured: `import './guard.mjs'; import './bad.mjs'` — guard does not
 * run).
 *
 * The manifest is searched from the directory of the main script (`process.argv[1]`, Node has already
 * made it absolute), without a script (`node -e`, REPL) — from the current directory.
 * The label in the refusal line is `NODE_GUARD_LABEL`, `node` by default.
 */
const main = process.argv[1];
assertSupportedNode({
  from: typeof main === 'string' && main !== '' ? dirname(main) : process.cwd(),
  label: process.env.NODE_GUARD_LABEL || 'node',
});
