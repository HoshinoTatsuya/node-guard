import { readNodeEnvironment } from './read-node-environment';
import type { NodeEnvironment } from './types/node-environment.type';

/**
 * Среда процесса ОДНОЙ строкой — первой строкой лога на старте: разбор
 * инцидента начинается с «на чём работало».
 *
 * ```
 * node 24.22.1 (v8 13.6.233.10, openssl 3.0.17, icu 77.1 полный) linux/x64, куча V8 2096 МиБ, cgroup 512 МиБ, ядер 2
 * ```
 *
 * Куча V8 больше потолка cgroup — сборщик мусора не успеет до OOM-killer:
 * это видно в той же строке (`--max-old-space-size` меньше `cgroup`).
 */
export function nodeEnvironmentReport(environment: NodeEnvironment = readNodeEnvironment()): string {
  const MIB = 1024 * 1024;
  const icu =
    environment.icu === undefined
      ? 'icu нет'
      : `icu ${environment.icu} ${environment.fullIcu ? 'полный' : 'small'}`;
  const cgroup =
    environment.cgroupMemoryBytes === null
      ? 'cgroup без потолка'
      : `cgroup ${Math.round(environment.cgroupMemoryBytes / MIB)} МиБ`;
  return (
    `node ${environment.node} (v8 ${environment.v8}, openssl ${environment.openssl === undefined ? 'нет' : environment.openssl}, ${icu}) ` +
    `${environment.platform}/${environment.arch}, куча V8 ${Math.round(environment.heapLimitBytes / MIB)} МиБ, ${cgroup}, ядер ${environment.cpus}`
  );
}
