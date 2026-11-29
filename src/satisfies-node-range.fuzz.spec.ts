import { satisfies, validRange } from 'semver';

import { satisfiesNodeRange } from './satisfies-node-range';

/**
 * Random range notations against the semver oracle — a pinned cross-check
 * (previously a one-off run: 20 000 notations × 189 versions, 3 776 409 comparisons,
 * 0 mismatches). Here — a deterministic seed and a bounded size, so that
 * a failure is reproducible and the run stays short: 3 000 notations (1 135
 * distinct — the generator is the same as in the one-off run, and it repeats) ×
 * 117 versions ≈ 133 k comparisons.
 *
 * For each notation: accepted by us — the answer matches `semver.satisfies` on
 * each version; rejected — semver does not accept it either, or it is
 * a deliberate refusal ("lets everything through" `*` or a prerelease).
 */
const SEED = 12_345;
const RANGES = 3_000;

/** An LCG with the same seed as in the one-off run: a failure is reproduced exactly. */
const generator = (seed: number) => {
  let state = seed;
  return (n: number): number => {
    state = (state * 1_103_515_245 + 12_345) & 0x7fffffff;
    return state % n;
  };
};

const VERSIONS = [0, 1, 18, 20, 22, 23, 24, 25, 26]
  .flatMap((major) =>
    [0, 1, 10, 11, 12, 99].flatMap((minor) => [0, 9].map((patch) => `${major}.${minor}.${patch}`)),
  )
  .concat(['24.0.1', '24.11.1', '25.0.1', '0.0.1', '0.0.9', '0.1.0', '0.1.1', '0.2.0', '26.99.9']);

function ranges(seed: number, count: number): string[] {
  const rnd = generator(seed);
  const num = (): number => [0, 1, 2, 9, 10, 18, 20, 22, 23, 24, 25, 26][rnd(12)] ?? 0;
  const part = (): string => {
    const kind = rnd(10);
    const wildcard = ['x', 'X', '*'][rnd(3)] ?? 'x';
    if (kind === 0) {
      return String(num());
    }
    if (kind === 1) {
      return `${num()}.${wildcard}`;
    }
    if (kind === 2) {
      return `${num()}.${num()}.${wildcard}`;
    }
    return `${num()}.${num()}.${num()}`;
  };
  const comparator = (): string =>
    `${['', '>=', '>', '<', '<=', '=', '^', '~', 'v', '>= ', '~>'][rnd(11)]}${part()}`;
  const set = (): string => Array.from({ length: 1 + rnd(2) }, comparator).join(' ');
  return Array.from({ length: count }, () => {
    const kind = rnd(8);
    if (kind === 0) {
      return `${part()} - ${part()}`;
    }
    return kind === 1 ? `${set()} || ${set()}` : set();
  });
}

describe(`satisfiesNodeRange against semver on random notations (seed ${SEED})`, () => {
  const all = ranges(SEED, RANGES);
  const accepted: string[] = [];
  const refused: string[] = [];
  for (const range of all) {
    try {
      satisfiesNodeRange('24.0.0', range);
      accepted.push(range);
    } catch {
      refused.push(range);
    }
  }

  it('the sample did not degenerate: 117 versions, more than 1000 distinct notations, accepted ones and refusals', () => {
    expect({
      versions: VERSIONS.length,
      distinct: new Set(all).size > 1_000,
      accepted: accepted.length > RANGES / 2,
      refused: refused.length > 0,
    }).toEqual({ versions: 117, distinct: true, accepted: true, refused: true });
  });

  it('accepted notations answer like semver on each version', () => {
    const mismatches: string[] = [];
    for (const range of accepted) {
      for (const version of VERSIONS) {
        const ours = satisfiesNodeRange(version, range);
        if (ours !== satisfies(version, range)) {
          mismatches.push(`"${range}" on ${version}: ours ${ours}`);
        }
      }
    }
    expect(mismatches.slice(0, 10)).toEqual([]);
  });

  it('rejected notations are unparsable for semver too or a deliberate refusal ("lets everything through")', () => {
    const wrong = refused.filter((range) => {
      const valid = validRange(range);
      return valid !== null && valid !== '*';
    });
    expect(wrong.slice(0, 10)).toEqual([]);
  });
});
