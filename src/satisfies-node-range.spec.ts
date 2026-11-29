import { normalizeNodeRange } from './parse-node-range';
import { satisfiesNodeRange } from './satisfies-node-range';

/**
 * Each comparison is checked on both sides of the bound: a "lets through" check without a
 * "does not let through" check is green on a parser that lets everything through.
 */
describe('satisfiesNodeRange: npm semver ranges', () => {
  it.each([
    ['>=24.0.0', '24.0.0', true],
    ['>=24.0.0', '23.99.99', false],
    ['>24.0.0', '24.0.1', true],
    ['>24.0.0', '24.0.0', false],
    ['<=24.11.0', '24.11.0', true],
    ['<=24.11.0', '24.11.1', false],
    ['<25.0.0', '24.99.99', true],
    ['<25.0.0', '25.0.0', false],
    ['=24.11.0', '24.11.0', true],
    ['=24.11.0', '24.11.1', false],
    ['24.11.0', '24.11.0', true],
    ['24.11.0', '24.12.0', false],
    ['^24.11.0', '24.99.0', true],
    ['^24.11.0', '24.10.9', false],
    ['^24.11.0', '25.0.0', false],
    ['>=24.0.0 <25.0.0', '24.5.0', true],
    ['>=24.0.0 <25.0.0', '25.0.0', false],
    ['>=26.0.0 || ^24.11.0', '24.12.0', true],
    ['>=26.0.0 || ^24.11.0', '25.0.0', false],
    // A space after the operator is the same notation (semver accepts it).
    ['>= 24.0.0', '24.1.0', true],
    ['>= 24.0.0', '23.9.9', false],
  ])('"%s" against %s → %s', (range, version, expected) => {
    expect(satisfiesNodeRange(version, range)).toBe(expected);
  });

  // Previously a refusal "outside the supported syntax"; now the semver semantics.
  it.each([
    // `~` — up to the next minor; `~X` — up to the next major.
    ['~24.11.0', '24.11.9', true],
    ['~24.11.0', '24.12.0', false],
    ['~24.11.0', '24.10.9', false],
    ['~>24.11', '24.11.0', true],
    ['~>24.11', '24.12.0', false],
    ['~24', '24.99.0', true],
    ['~24', '25.0.0', false],
    ['~ 24.1', '24.1.5', true],
    ['~ 24.1', '24.2.0', false],
    // Partial versions and wildcards: `24` = `24.x` = `24.*` = `>=24.0.0 <25.0.0`.
    ['24', '24.99.0', true],
    ['24', '25.0.0', false],
    ['24', '23.99.99', false],
    ['24.x', '24.0.0', true],
    ['24.X', '25.0.0', false],
    ['24.*', '23.0.0', false],
    ['24.11.x', '24.11.3', true],
    ['24.11.x', '24.12.0', false],
    // With an operator: `>=24` — from 24.0.0, `>24` — above any 24.x, `<=24.1` — any 24.1.x.
    ['>=24', '24.0.0', true],
    ['>=24', '23.99.99', false],
    ['>24', '25.0.0', true],
    ['>24', '24.99.0', false],
    ['<24', '23.99.99', true],
    ['<24', '24.0.0', false],
    ['<=24.1', '24.1.99', true],
    ['<=24.1', '24.2.0', false],
    ['>=v24.0.0', '24.0.0', true],
    ['>=v24.0.0', '23.0.0', false],
    // `^` with major 0 — up to the next non-zero part, as in semver.
    ['^0.2.3', '0.2.9', true],
    ['^0.2.3', '0.3.0', false],
    ['^0.0.3', '0.0.3', true],
    ['^0.0.3', '0.0.4', false],
    ['^24', '24.5.0', true],
    ['^24', '25.0.0', false],
    // A hyphen range: the lower end inclusive, a partial upper one — up to the end of the major.
    ['18.0.0 - 20.x', '18.0.0', true],
    ['18.0.0 - 20.x', '20.99.0', true],
    ['18.0.0 - 20.x', '21.0.0', false],
    ['18.0.0 - 20.x', '17.9.9', false],
    ['24.0.0 - 25.0.0', '25.0.0', true],
    ['24.0.0 - 25.0.0', '25.0.1', false],
    ['24.1 - 24.2', '24.2.9', true],
    ['24.1 - 24.2', '24.3.0', false],
    // Sets with partial versions.
    ['^24.0.0 || 24.x', '24.3.0', true],
    ['20.x || >=24', '22.0.0', false],
    ['20.x || >=24', '20.19.0', true],
    // `*` inside a set with a bound — the bound decides (as in semver).
    ['>=24 *', '24.0.0', true],
    ['>=24 *', '23.0.0', false],
    // `>*` lets nothing through.
    ['>* || 24', '24.0.0', true],
    ['>* || 24', '25.0.0', false],
  ])('"%s" against %s → %s', (range, version, expected) => {
    expect(satisfiesNodeRange(version, range)).toBe(expected);
  });

  it.each([
    ['>=24.0.0 ||', 'an empty set'],
    ['|| >=24.0.0', 'an empty set'],
    ['', 'an empty set'],
    ['   ', 'an empty set'],
    // "Lets everything through" is valid in semver, here it is a refusal: the guard exists exactly against it.
    ['*', 'lets any Node version through'],
    ['x', 'lets any Node version through'],
    ['X.x.*', 'lets any Node version through'],
    ['>=0.0.0', 'lets any Node version through'],
    ['>=0', 'lets any Node version through'],
    ['^*', 'lets any Node version through'],
    ['~x', 'lets any Node version through'],
    ['* - *', 'lets any Node version through'],
    ['>=24.0.0 || *', 'lets any Node version through'],
    // Unparsable — a refusal, the answer to garbage does not depend on the version.
    ['garbage', 'a comparison outside the supported syntax'],
    ['24 | 25', 'a comparison outside the supported syntax'],
    ['>=', 'a comparison outside the supported syntax'],
    ['>= ~24', 'a comparison outside the supported syntax'],
    ['18 - 20 - 22', 'a comparison outside the supported syntax'],
    ['>=18 - 20', 'a comparison outside the supported syntax'],
    ['24.0.0.0', 'a comparison outside the supported syntax'],
    ['^24.0.0 || 24.y', 'a comparison outside the supported syntax'],
    // A leading zero is not a version in semver either.
    ['>=024.0.0', 'a comparison outside the supported syntax'],
    // A prerelease and a build — a refusal with a reason.
    ['>=24.0.0-rc.1', 'a prerelease tag'],
    ['24.0.0+build', 'a prerelease tag'],
    ['18.0.0-0 - 20', 'a prerelease tag'],
    ['>=99999999999999999999', 'outside the safe integer range'],
  ])('"%s" — a refusal, not "lets through" or "does not let through"', (range, reason) => {
    expect(() => satisfiesNodeRange('24.11.0', range)).toThrow(reason);
  });

  it('a version that is not X.Y.Z (a prerelease build) — a refusal', () => {
    expect(() => satisfiesNodeRange('25.0.0-pre', '>=24.0.0')).toThrow('not an X.Y.Z version');
  });
});

describe('normalizeNodeRange: the notation in expanded form', () => {
  it.each([
    ['>=24.0.0', '>=24.0.0'],
    ['>= 24.0.0 <25.0.0', '>=24.0.0 <25.0.0'],
    ['^24.11', '>=24.11.0 <25.0.0'],
    ['~24.11.3', '>=24.11.3 <24.12.0'],
    ['^0.2.3', '>=0.2.3 <0.3.0'],
    ['^0.0.3', '>=0.0.3 <0.0.4'],
    ['24.x || >=26', '>=24.0.0 <25.0.0 || >=26.0.0'],
    ['>24', '>=25.0.0'],
    ['<=24.1', '<24.2.0'],
    ['18.0.0 - 20.x', '>=18.0.0 <21.0.0'],
    ['* - 20', '<21.0.0'],
    ['24.11.0', '=24.11.0'],
    ['>* || 24', '<0.0.0 || >=24.0.0 <25.0.0'],
    ['>=0.0.0 <30', '<30.0.0'],
  ])('«%s» → «%s»', (range, expected) => {
    expect(normalizeNodeRange(range)).toBe(expected);
  });

  it('the refusals are the same as for parsing', () => {
    expect(() => normalizeNodeRange('*')).toThrow('lets any Node version through');
    expect(() => normalizeNodeRange('~24.0.0-rc')).toThrow('a prerelease tag');
  });
});
