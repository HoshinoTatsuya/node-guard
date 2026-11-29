import { satisfies, validRange } from 'semver';

import { satisfiesNodeRange } from './satisfies-node-range';

/**
 * The oracle is the semver package (only in tests: at runtime an empty notation and `*` are
 * "lets everything through" for it, see the README). The grid is notations × versions:
 *  - a notation our parser ACCEPTS answers like `semver.satisfies`
 *    on each version of the grid;
 *  - a notation it REJECTS is rejected by semver too (`validRange` → null),
 *    or it is a deliberate refusal: semver considers it "lets everything through" (`*`), or
 *    it has a prerelease tag. Otherwise a refusal on a valid notation would go unnoticed.
 * Such a test catches mismatches like the former `^0.x`, which are not visible on
 * point examples (external audit 13.11.2026).
 */
const VERSIONS = [
  '0.0.3',
  '0.0.4',
  '0.2.3',
  '0.2.9',
  '0.3.0',
  '1.0.0',
  '18.0.0',
  '20.19.0',
  '21.0.0',
  '22.12.0',
  '23.99.99',
  '24.0.0',
  '24.0.1',
  '24.10.9',
  '24.11.0',
  '24.11.1',
  '24.12.0',
  '24.99.0',
  '25.0.0',
  '25.0.1',
  '25.1.0',
  '26.0.0',
  '26.1.0',
];
const PARTIALS = [
  '24',
  '24.x',
  '24.X',
  '24.*',
  '24.11',
  '24.11.x',
  '24.x.3',
  '24.11.0',
  '24.0.0',
  '25',
  '25.0',
  '25.0.0',
  'v24.11.0',
  '0',
  '0.2',
  '0.2.3',
  '0.0.3',
  '0.x',
  'x',
  '*',
  '024.0.0',
  '24.0.0-rc.1',
];
const SIGNS = ['', '=', '>', '>=', '<', '<=', '~', '~>', '^'];

const comparators = SIGNS.flatMap((sign) => PARTIALS.map((partial) => `${sign}${partial}`));
const ranges = [
  ...comparators,
  // Pairs inside a set, unions, hyphen ranges.
  ...comparators.flatMap((a) => comparators.filter((_, i) => i % 11 === 0).map((b) => `${a} ${b}`)),
  ...comparators
    .filter((_, i) => i % 7 === 0)
    .flatMap((a) => comparators.filter((_, i) => i % 13 === 0).map((b) => `${a} || ${b}`)),
  ...PARTIALS.flatMap((a) => PARTIALS.map((b) => `${a} - ${b}`)),
  // A space after the operator and other notation forms.
  '>= 24.0.0',
  '>= 24.0.0 < 25.0.0',
  '~ 24.1',
  '~> 24.1',
  '^ 24',
  '<  25',
  '18.0.0 - 20.x',
  'v18 - v20',
  '>=18 <20 || >=22',
  '>=24.0.0||<1',
  '>=0.0.0',
  '>=0.0.0 <30',
  '>=24.0.0 ||',
  '|| 24',
  '',
  '   ',
  '24 | 25',
  '>= ~24',
  '18 - 20 - 22',
  '>=18 - 20',
  '24.0.0+build',
  '24.0',
  '24.0.0.0',
];

/** A prerelease tag or a build after a version: `24.0.0-rc.1`, `24.0.0+build`. */
const PRERELEASE = /\d[-+][0-9A-Za-z]/;

describe('satisfiesNodeRange agrees with semver', () => {
  const accepted: string[] = [];
  const refused: string[] = [];
  for (const range of ranges) {
    try {
      satisfiesNodeRange('24.0.0', range);
      accepted.push(range);
    } catch {
      refused.push(range);
    }
  }

  it('the sample did not degenerate: many accepted notations and refusals of each kind', () => {
    expect(accepted.length).toBeGreaterThan(1500);
    expect(refused.filter((range) => validRange(range) === null).length).toBeGreaterThan(50);
    expect(refused.filter((range) => validRange(range) === '*').length).toBeGreaterThan(20);
    expect(refused.filter((range) => PRERELEASE.test(range)).length).toBeGreaterThan(20);
  });

  it('an accepted notation × each version — the same answer as semver', () => {
    const mismatches: string[] = [];
    for (const range of accepted) {
      for (const version of VERSIONS) {
        const ours = satisfiesNodeRange(version, range);
        const theirs = satisfies(version, range);
        if (ours !== theirs) {
          mismatches.push(`"${range}" ${version}: ours ${ours}, semver ${theirs}`);
        }
      }
    }
    expect(mismatches).toEqual([]);
  });

  it('a rejected notation is unparsable for semver too, or a deliberate refusal', () => {
    const unexplained = refused.filter(
      (range) => validRange(range) !== null && validRange(range) !== '*' && !PRERELEASE.test(range),
    );
    expect(unexplained.map((range) => `«${range}» → semver «${validRange(range)}»`)).toEqual([]);
  });
});
