import type { OpensslVersion } from './types/openssl-version.type';

/**
 * Версия OpenSSL для сравнения: `3.0.17+quic` → [3, 0, 17, ''], `1.1.1w` →
 * [1, 1, 1, 'w'], `3.0` → [3, 0, 0, '']; не начинается с `X.Y` — null.
 * Буквенный патч OpenSSL 1.x (`1.1.1a` … `1.1.1w`, у 0.9.8 — до `zh`) — часть
 * версии, а не мусор: `1.1.1w` новее `1.1.1k`.
 */
export function opensslVersion(text: string): OpensslVersion | null {
  const match = /^(\d+)\.(\d+)(?:\.(\d+)([a-z]*))?/.exec(text);
  return match === null
    ? null
    : [
        Number(match[1]),
        Number(match[2]),
        Number(match[3] === undefined ? 0 : match[3]),
        match[4] === undefined ? '' : match[4],
      ];
}
