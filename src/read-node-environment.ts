// Без схемы `node:` — защита выполняется и на старом Node (см. check-supported-node.ts).
// biome-ignore lint/style/useNodejsImportProtocol: см. комментарий выше
import * as os from 'os';
// biome-ignore lint/style/useNodejsImportProtocol: см. комментарий выше
import { getHeapStatistics } from 'v8';

import { detectFullIcu } from './detect-full-icu';
import { readCgroupMemoryLimit } from './read-cgroup-memory-limit';
import type { NodeEnvironment } from './types/node-environment.type';

/** Среда текущего процесса — для проверки на старте и отчёта одной строкой. */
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
    // availableParallelism учитывает привязку к ядрам (Node 18.14+); старее — число ядер.
    // Пустой os.cpus() (нет /proc/stat) — одно ядро, а не ноль: процесс же исполняется.
    cpus: typeof parallelism === 'function' ? parallelism() : Math.max(1, os.cpus().length),
  };
}
