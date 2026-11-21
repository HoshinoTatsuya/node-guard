// Без схемы `node:` — защита выполняется и на старом Node (см. check-supported-node.ts).
// biome-ignore lint/style/useNodejsImportProtocol: см. комментарий выше
import { readFileSync } from 'fs';

import { cgroupAncestors } from './cgroup-ancestors';
import { CGROUP } from './constants/cgroup.constant';

/**
 * Потолок памяти cgroup процесса, байт; null — потолка нет (`max`, значение
 * «без ограничения» cgroup v1) или cgroup не найден (не Linux, не контейнер).
 *
 * Своя cgroup процесса — из `/proc/self/cgroup`, а не корень `/sys/fs/cgroup`:
 * при `--cgroupns=host`, в юните systemd с `MemoryMax=` и во вложенной cgroup
 * корень — это корень хоста (у него `memory.max` нет вовсе), и потолок не
 * находился (замер: контейнер `--memory=256m --cgroupns=host` — null).
 *  - v2 (`0::<путь>`): `memory.max` своей cgroup и КАЖДОЙ родительской до
 *    корня — действует наименьший (лимит пода поверх контейнера без своего);
 *  - v1 (контроллер `memory`): `hierarchical_memory_limit` из `memory.stat` —
 *    ядро уже учло предков; нет — `memory.limit_in_bytes`; своя cgroup не
 *    смонтирована (docker без cgroupns монтирует свою как корень) — то же
 *    в корне монтирования.
 * `/proc/self/cgroup` не читается (не Linux, свой `read` в тестах) — прежний
 * путь: корневые файлы v2, затем v1; `max` в первом больше не обрывает поиск.
 */
export function readCgroupMemoryLimit(
  read: (path: string) => string = (path) => readFileSync(path, 'utf8'),
): number | null {
  const attempt = (path: string): string | null => {
    try {
      return read(path).trim();
    } catch {
      return null;
    }
  };
  /** Число байт потолка или null («без ограничения» или не число). */
  const limitOf = (text: string): number | null => {
    const value = Number(text);
    // v1 без ограничения пишет почти 2^63, выровненное по странице.
    return text === 'max' ||
      text === '' ||
      !Number.isFinite(value) ||
      value <= 0 ||
      value >= CGROUP.unlimitedFrom
      ? null
      : value;
  };

  const membership = attempt(CGROUP.selfMembership);
  if (membership !== null) {
    const lines = membership.split('\n').map((line) => line.trim());
    for (const line of lines) {
      const unified = /^0::(\/.*)$/.exec(line);
      if (unified !== null) {
        let smallest: number | null = null;
        for (const directory of cgroupAncestors(unified[1] as string)) {
          const text = attempt(`${CGROUP.mount}${directory}/memory.max`);
          const limit = text === null ? null : limitOf(text);
          if (limit !== null && (smallest === null || limit < smallest)) {
            smallest = limit;
          }
        }
        return smallest;
      }
    }
    for (const line of lines) {
      const fields = line.split(':');
      if (fields.length >= 3 && (fields[1] as string).split(',').indexOf('memory') >= 0) {
        const own = fields.slice(2).join(':');
        for (const directory of own === '/' ? [''] : [own, '']) {
          const base = `${CGROUP.mount}/memory${directory}`;
          const stat = attempt(`${base}/memory.stat`);
          const hierarchical = stat === null ? null : /^hierarchical_memory_limit (\d+)$/m.exec(stat);
          if (hierarchical !== null) {
            return limitOf(hierarchical[1] as string);
          }
          const limit = attempt(`${base}/memory.limit_in_bytes`);
          if (limit !== null) {
            return limitOf(limit);
          }
        }
        return null;
      }
    }
  }
  for (const path of [`${CGROUP.mount}/memory.max`, `${CGROUP.mount}/memory/memory.limit_in_bytes`]) {
    const text = attempt(path);
    const limit = text === null ? null : limitOf(text);
    if (limit !== null) {
      return limit;
    }
  }
  return null;
}
