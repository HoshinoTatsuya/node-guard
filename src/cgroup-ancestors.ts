/**
 * Путь cgroup и все его предки до корня монтирования: `/a/b` → `/a/b`, `/a`, ``.
 * Путь с `..` (cgroup вне своего пространства имён) — только корень: подниматься
 * по чужому дереву нечего.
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
