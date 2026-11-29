import type { OpensslVersion } from './types/openssl-version.type';

/**
 * An OpenSSL version for comparison: `3.0.17+quic` → [3, 0, 17, ''], `1.1.1w` →
 * [1, 1, 1, 'w'], `3.0` → [3, 0, 0, '']; does not start with `X.Y` — null.
 * The letter patch of OpenSSL 1.x (`1.1.1a` … `1.1.1w`, for 0.9.8 — up to `zh`) is part
 * of the version, not garbage: `1.1.1w` is newer than `1.1.1k`.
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
