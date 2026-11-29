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
