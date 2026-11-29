// Without the `node:` scheme — the guard runs on an old Node too (see check-supported-node.ts).
// biome-ignore lint/style/useNodejsImportProtocol: see the comment above
import { readFileSync } from 'fs';

import { cgroupAncestors } from './cgroup-ancestors';
import { CGROUP } from './constants/cgroup.constant';

/**
 * The process's cgroup memory cap, bytes; null — there is no cap (`max`, the cgroup v1
 * "unlimited" value) or no cgroup was found (not Linux, not a container).
 *
 * The process's own cgroup comes from `/proc/self/cgroup`, not the root `/sys/fs/cgroup`:
 * with `--cgroupns=host`, in a systemd unit with `MemoryMax=` and in a nested cgroup
 * the root is the host's root (it has no `memory.max` at all), and the cap was not
 * found (measured: a container `--memory=256m --cgroupns=host` — null).
 *  - v2 (`0::<path>`): `memory.max` of the own cgroup and of EACH parent up to the
 *    root — the smallest one applies (a pod limit on top of a container without its own);
 *  - v1 (the `memory` controller): `hierarchical_memory_limit` from `memory.stat` —
 *    the kernel has already accounted for the ancestors; if absent — `memory.limit_in_bytes`; the own cgroup is not
 *    mounted (docker without cgroupns mounts its own as the root) — the same
 *    at the mount root.
 * `/proc/self/cgroup` cannot be read (not Linux, a custom `read` in tests) — the old
 * path: the v2 root files, then v1; `max` in the first one no longer stops the search.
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
  /** The number of bytes of the cap, or null ("unlimited" or not a number). */
  const limitOf = (text: string): number | null => {
    const value = Number(text);
    // v1 without a limit writes almost 2^63 aligned to a page.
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
