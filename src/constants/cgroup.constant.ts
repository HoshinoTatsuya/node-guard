/** Where and how the cgroup memory cap is read. */
export const CGROUP = {
  /** Process membership: `0::<path>` for v2, `N:memory:<path>` for v1. */
  selfMembership: '/proc/self/cgroup',
  /** The mount point of the cgroup hierarchy. */
  mount: '/sys/fs/cgroup',
  /** v1 "unlimited" writes almost 2^63 aligned to a page: everything from 2^62 is not a cap. */
  unlimitedFrom: 2 ** 62,
} as const;
