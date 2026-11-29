import { readNodeEnvironment } from './read-node-environment';
import type { NodeEnvironment } from './types/node-environment.type';

/**
 * The process environment in ONE line — the first log line at startup: investigating
 * an incident starts with "what was it running on".
 *
 * ```
 * node 24.22.1 (v8 13.6.233.10, openssl 3.0.17, icu 77.1 full) linux/x64, V8 heap 2096 MiB, cgroup 512 MiB, cpus 2
 * ```
 *
 * A V8 heap above the cgroup cap means the garbage collector will not make it before the OOM killer:
 * this is visible in the same line (`--max-old-space-size` below `cgroup`).
 */
export function nodeEnvironmentReport(environment: NodeEnvironment = readNodeEnvironment()): string {
  const MIB = 1024 * 1024;
  const icu =
    environment.icu === undefined
      ? 'icu none'
      : `icu ${environment.icu} ${environment.fullIcu ? 'full' : 'small'}`;
  const cgroup =
    environment.cgroupMemoryBytes === null
      ? 'cgroup unlimited'
      : `cgroup ${Math.round(environment.cgroupMemoryBytes / MIB)} MiB`;
  return (
    `node ${environment.node} (v8 ${environment.v8}, openssl ${environment.openssl === undefined ? 'none' : environment.openssl}, ${icu}) ` +
    `${environment.platform}/${environment.arch}, V8 heap ${Math.round(environment.heapLimitBytes / MIB)} MiB, ${cgroup}, cpus ${environment.cpus}`
  );
}
