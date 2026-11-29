import { compareOpensslVersions } from './compare-openssl-versions';
import { opensslVersion } from './openssl-version';
import type { NodeEnvironment } from './types/node-environment.type';
import type { NodeEnvironmentRequirements } from './types/node-environment-requirements.type';
import { valueText } from './value-text';

/**
 * Why the environment does not fit — a reason for each unmet requirement;
 * an empty list means it fits. A typo in the requirements (OpenSSL not `X.Y[.Z[letters]]`,
 * an empty platform list) is an exception: a silently skipped requirement is worse than
 * a refusal. "Could not determine" (a build without crypto or without Intl, no facts about
 * memory with `heapWithinCgroup`) is a refusal.
 */
export function nodeEnvironmentReasons(
  requirements: NodeEnvironmentRequirements,
  environment: Pick<NodeEnvironment, 'openssl' | 'icu' | 'fullIcu' | 'platform' | 'arch'> &
    Partial<Pick<NodeEnvironment, 'heapLimitBytes' | 'cgroupMemoryBytes'>>,
): string[] {
  const reasons: string[] = [];
  // The text of a setting value for a refusal: JSON.stringify throws on a BigInt,
  // a cycle and a throwing toJSON — and "a typo in the requirements" would become a TypeError.
  const shown = (value: unknown): string => {
    try {
      return String(JSON.stringify(value));
    } catch {
      return valueText(value);
    }
  };
  const { platforms, arches } = requirements;
  for (const [name, list] of [
    ['platforms', platforms],
    ['arches', arches],
  ] as const) {
    if (list !== undefined && (!Array.isArray(list) || list.length === 0)) {
      // An empty list is not "no restrictions" but a typo in the settings.
      throw new Error(`${name} must be a non-empty list, got ${shown(list)}`);
    }
  }
  if (requirements.minOpenssl !== undefined) {
    const floor =
      typeof requirements.minOpenssl === 'string' &&
      /^\d+\.\d+(\.\d+[a-z]{0,2})?$/.test(requirements.minOpenssl)
        ? opensslVersion(requirements.minOpenssl)
        : null;
    if (floor === null) {
      throw new Error(
        `minOpenssl must be a version X.Y, X.Y.Z or X.Y.Z with a letter patch (1.1.1w), got "${valueText(requirements.minOpenssl)}"`,
      );
    }
    const actual = typeof environment.openssl === 'string' ? opensslVersion(environment.openssl) : null;
    if (actual === null) {
      reasons.push(
        `the OpenSSL version cannot be determined ("${valueText(environment.openssl)}"), ≥ ${requirements.minOpenssl} is required`,
      );
    } else if (compareOpensslVersions(actual, floor) < 0) {
      reasons.push(`OpenSSL ${String(environment.openssl)} is below the required ${requirements.minOpenssl}`);
    }
  }
  if (requirements.fullIcu === true && !environment.fullIcu) {
    reasons.push(
      environment.icu === undefined
        ? 'Node is built without ICU (Intl), full ICU is required'
        : `ICU ${environment.icu} without full data (small-icu): locales other than English are unavailable`,
    );
  }
  if (platforms !== undefined && platforms.indexOf(environment.platform) < 0) {
    reasons.push(
      `platform ${environment.platform} is not among the allowed ones (${platforms.map(valueText).join(', ')})`,
    );
  }
  if (arches !== undefined && arches.indexOf(environment.arch) < 0) {
    reasons.push(
      `architecture ${environment.arch} is not among the allowed ones (${arches.map(valueText).join(', ')})`,
    );
  }
  if (requirements.heapWithinCgroup === true) {
    const { heapLimitBytes, cgroupMemoryBytes } = environment;
    if (heapLimitBytes === undefined || cgroupMemoryBytes === undefined) {
      reasons.push(
        'the V8 heap cap and the cgroup cap cannot be determined (no facts about memory), heapWithinCgroup is required',
      );
    } else if (cgroupMemoryBytes !== null && heapLimitBytes > cgroupMemoryBytes) {
      const MIB = 1024 * 1024;
      reasons.push(
        `the V8 heap of ${Math.round(heapLimitBytes / MIB)} MiB is above the cgroup cap of ${Math.round(cgroupMemoryBytes / MIB)} MiB: ` +
          'the garbage collector will not make it before the OOM killer — set --max-old-space-size below the cap',
      );
    }
  }
  return reasons;
}
