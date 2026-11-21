/** Где и как читается потолок памяти cgroup. */
export const CGROUP = {
  /** Принадлежность процесса: `0::<путь>` у v2, `N:memory:<путь>` у v1. */
  selfMembership: '/proc/self/cgroup',
  /** Точка монтирования иерархии cgroup. */
  mount: '/sys/fs/cgroup',
  /** v1 «без ограничения» пишет почти 2^63, выровненное по странице: всё от 2^62 — не потолок. */
  unlimitedFrom: 2 ** 62,
} as const;
