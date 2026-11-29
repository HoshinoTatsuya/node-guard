// Without the `node:` scheme — the guard runs on an old Node too (see check-supported-node.ts).
// biome-ignore lint/style/useNodejsImportProtocol: see the comment above
import * as os from 'os';
// biome-ignore lint/style/useNodejsImportProtocol: see the comment above
import { getHeapStatistics } from 'v8';

import { detectFullIcu } from './detect-full-icu';
import { readCgroupMemoryLimit } from './read-cgroup-memory-limit';
import type { NodeEnvironment } from './types/node-environment.type';

/** The environment of the current process — for the startup check and the one-line report. */
export function readNodeEnvironment(): NodeEnvironment {
  const parallelism = (os as { availableParallelism?: () => number }).availableParallelism;
  return {
    node: process.versions.node,
    v8: process.versions.v8,
    openssl: process.versions.openssl,
    icu: process.versions.icu,
    fullIcu: detectFullIcu(),
    platform: process.platform,
    arch: process.arch,
    heapLimitBytes: getHeapStatistics().heap_size_limit,
    cgroupMemoryBytes: readCgroupMemoryLimit(),
    // availableParallelism accounts for CPU affinity (Node 18.14+); older — the number of cores.
    // An empty os.cpus() (no /proc/stat) — one core, not zero: the process is running after all.
    cpus: typeof parallelism === 'function' ? parallelism() : Math.max(1, os.cpus().length),
  };
}
