/**
 * A cgroup path and all its ancestors up to the mount root: `/a/b` → `/a/b`, `/a`, ``.
 * A path with `..` (a cgroup outside its namespace) — only the root: there is nothing to climb
 * in someone else's tree.
 */
export function cgroupAncestors(path: string): string[] {
  const parts = path.split('/').filter((part) => part !== '');
  if (parts.indexOf('..') >= 0) {
    return [''];
  }
  const result: string[] = [];
  for (let length = parts.length; length > 0; length--) {
    result.push(`/${parts.slice(0, length).join('/')}`);
  }
  result.push('');
  return result;
}
