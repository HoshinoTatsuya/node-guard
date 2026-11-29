import type { OpensslVersion } from './types/openssl-version.type';

/**
 * Comparing OpenSSL versions COMPONENT-WISE: the fold `major*1e6 + minor*1e3 +
 * patch` mixed up parts of 1000 and above. Patch letters — first by length (`zh` after
 * `z`), then alphabetically; without a letter — before any letter (`1.1.1` < `1.1.1a`).
 */
export function compareOpensslVersions(a: OpensslVersion, b: OpensslVersion): number {
  for (let index = 0; index < 3; index++) {
    const difference = (a[index] as number) - (b[index] as number);
    if (difference !== 0) {
      return difference;
    }
  }
  if (a[3].length !== b[3].length) {
    return a[3].length - b[3].length;
  }
  return a[3] < b[3] ? -1 : a[3] > b[3] ? 1 : 0;
}
