import type { NodeRangeOperator } from './constants/node-range-operator.constant';
import { NODE_RANGE_OPERATOR, NODE_RANGE_SYNTAX } from './constants/node-range-operator.constant';

/** A version `X.Y.Z` as three numbers. */
export type NodeVersionTuple = readonly [number, number, number];

/** One comparison after the notation is expanded: `>=24.0.0`, `<25.0.0`. */
export interface NodeRangeComparator {
  readonly operator: NodeRangeOperator;
  readonly version: NodeVersionTuple;
}

/** A version part: a number or a wildcard (`x`, `X`, `*`, an omitted part). */
type Part = number | null;
type PartialVersion = readonly [Part, Part, Part];

const { greaterOrEqual: GTE, greater: GT, lessOrEqual: LTE, less: LT, equal: EQ } = NODE_RANGE_OPERATOR;

/** A version part without leading zeros (as in semver: `024` is not a version) or a wildcard. */
const PARTIAL_VERSION = /^v?(0|[1-9]\d*|[xX*])(?:\.(0|[1-9]\d*|[xX*])(?:\.(0|[1-9]\d*|[xX*]))?)?$/;
/** A prerelease tag or build metadata after a full version. */
const PRERELEASE_OR_BUILD = /^v?\d+\.\d+\.\d+[-+]/;
/** The operator and the comparison body; long operators before short ones. */
const COMPARATOR = /^(~>|~|\^|<=|>=|<|>|=)?(.*)$/;
/** A space between the operator and the version (`>= 24`, `~ 24.1`, `^ 24`) — the same notation. */
const OPERATOR_SPACE = /(^| )(~>|~|\^|<=|>=|<|>|=) (?=\S)/g;
/** A hyphen range is the whole set: `18.0.0 - 20.x`. */
const HYPHEN = /^(\S+) - (\S+)$/;
const WHITESPACE = /\s+/g;

/** No version at all: in semver `<0.0.0-0`, for versions without a prerelease — `<0.0.0`. */
const NOTHING: NodeRangeComparator = { operator: LT, version: [0, 0, 0] };

const comparator = (operator: NodeRangeOperator, major: number, minor: number, patch: number) => ({
  operator,
  version: [major, minor, patch] as const,
});

const isWildcard = (id: string): boolean => (NODE_RANGE_SYNTAX.wildcards as readonly string[]).includes(id);

/**
 * `24`, `24.x`, `24.11`, `v24.11.0` → three parts; after the first wildcard
 * the lower parts mean nothing (`24.x.3` = `24.x`), as in semver.
 * Not parsed — null.
 */
function parsePartial(text: string, range: string): PartialVersion | null {
  if (PRERELEASE_OR_BUILD.test(text)) {
    // There is nothing to judge Node prereleases by in a range (the process version is always
    // X.Y.Z), and a "semver-like" comparison for them is a separate semantics.
    throw new Error(`a prerelease tag or build in a range is not supported: '${text}' in '${range}'`);
  }
  const match = PARTIAL_VERSION.exec(text);
  if (match === null) {
    return null;
  }
  const parts: Part[] = [];
  let wild = false;
  for (const id of [match[1], match[2], match[3]]) {
    wild = wild || id === undefined || isWildcard(id);
    const value = wild ? null : Number(id);
    if (value !== null && !Number.isSafeInteger(value)) {
      throw new Error(`a version part outside the safe integer range: '${text}' in '${range}'`);
    }
    parts.push(value);
  }
  return [parts[0] ?? null, parts[1] ?? null, parts[2] ?? null];
}

/** `24`, `>=24.x`, `<=24.1`, `>*` → comparisons by the semver x-range rules. */
function desugarXRange(operator: NodeRangeOperator | null, [major, minor, patch]: PartialVersion) {
  if (major === null) {
    // `>*` and `<*` let nothing through, `*`, `>=*`, `<=*` let everything through.
    return operator === GT || operator === LT ? [NOTHING] : [];
  }
  if (minor === null || patch === null) {
    if (operator === null || operator === EQ) {
      return minor === null
        ? [comparator(GTE, major, 0, 0), comparator(LT, major + 1, 0, 0)]
        : [comparator(GTE, major, minor, 0), comparator(LT, major, minor + 1, 0)];
    }
    if (operator === GT) {
      // `>24` is above any 24.x, that is, `>=25.0.0`.
      return minor === null ? [comparator(GTE, major + 1, 0, 0)] : [comparator(GTE, major, minor + 1, 0)];
    }
    if (operator === LTE) {
      // `<=24.1` is any 24.1.x, that is, `<24.2.0`.
      return minor === null ? [comparator(LT, major + 1, 0, 0)] : [comparator(LT, major, minor + 1, 0)];
    }
    return [comparator(operator, major, minor ?? 0, 0)];
  }
  return [comparator(operator ?? EQ, major, minor, patch)];
}

/** `~X.Y.Z` — up to the next minor; `~X` — up to the next major. */
function desugarTilde([major, minor, patch]: PartialVersion) {
  if (major === null) {
    return [];
  }
  if (minor === null) {
    return [comparator(GTE, major, 0, 0), comparator(LT, major + 1, 0, 0)];
  }
  return [comparator(GTE, major, minor, patch ?? 0), comparator(LT, major, minor + 1, 0)];
}

/** `^X.Y.Z` — up to the next major; with major 0 — up to the next non-zero part. */
function desugarCaret([major, minor, patch]: PartialVersion) {
  if (major === null) {
    return [];
  }
  if (minor === null) {
    return [comparator(GTE, major, 0, 0), comparator(LT, major + 1, 0, 0)];
  }
  if (patch === null) {
    return major === 0
      ? [comparator(GTE, 0, minor, 0), comparator(LT, 0, minor + 1, 0)]
      : [comparator(GTE, major, minor, 0), comparator(LT, major + 1, 0, 0)];
  }
  if (major !== 0) {
    return [comparator(GTE, major, minor, patch), comparator(LT, major + 1, 0, 0)];
  }
  return minor === 0
    ? [comparator(GTE, 0, 0, patch), comparator(LT, 0, 0, patch + 1)]
    : [comparator(GTE, 0, minor, patch), comparator(LT, 0, minor + 1, 0)];
}

/** `A - B`: the lower end is `>=`, the upper one is inclusive up to the last version of B. */
function desugarHyphen([fromMajor, fromMinor, fromPatch]: PartialVersion, to: PartialVersion) {
  // Parts after the first wildcard are already null (parsePartial), so `?? 0` gives
  // exactly `24` → `>=24.0.0`, `24.1` → `>=24.1.0`.
  const lower = fromMajor === null ? [] : [comparator(GTE, fromMajor, fromMinor ?? 0, fromPatch ?? 0)];
  const [toMajor, toMinor, toPatch] = to;
  let upper: NodeRangeComparator[];
  if (toMajor === null) {
    upper = [];
  } else if (toMinor === null) {
    upper = [comparator(LT, toMajor + 1, 0, 0)];
  } else if (toPatch === null) {
    upper = [comparator(LT, toMajor, toMinor + 1, 0)];
  } else {
    upper = [comparator(LTE, toMajor, toMinor, toPatch)];
  }
  return [...lower, ...upper];
}

/**
 * An `engines.node` range → comparison sets (it lets a version through if ALL comparisons
 * of at least one set hold). The syntax is npm semver ranges in full:
 * `>=`, `>`, `<=`, `<`, `=`, an exact and a partial version (`24`, `24.x`, `24.11`,
 * `v24.0.0`), `~`/`~>`, `^` (including major 0), a hyphen range
 * (`18.0.0 - 20.x`), sets separated by `||`, a space after the operator.
 * Expansion follows the semver rules; agreement with `semver.satisfies` is checked by
 * an oracle test on a grid of notations and versions.
 *
 * A refusal (throws) rather than "lets through":
 *  - a notation outside the syntax — "could not parse" and "lets through" are different answers;
 *  - an empty notation or an empty set (`>=24.0.0 ||`) and a set without bounds (`*`,
 *    `x`, `>=0.0.0`, `24 || *`): in semver this is "lets everything through", and the guard
 *    exists precisely so that this does not happen;
 *  - a prerelease tag (`>=24.0.0-rc.1`): there is nothing to judge the process version by it.
 *
 * The notation is parsed WHOLE: the answer to garbage does not depend on the version being checked.
 */
export function parseNodeRange(range: string): ReadonlyArray<ReadonlyArray<NodeRangeComparator>> {
  const text = range.trim().replace(WHITESPACE, ' ');

  return text.split(NODE_RANGE_SYNTAX.union).map((rawSet) => {
    const set = rawSet.trim();
    if (set === '') {
      throw new Error(`an empty set in the range '${range}'`);
    }
    const unparsable = (part: string): Error =>
      new Error(`a comparison outside the supported syntax: '${part}' in '${range}'`);

    let comparators: NodeRangeComparator[];
    const hyphen = HYPHEN.exec(set);
    if (hyphen !== null) {
      const fromText = hyphen[1] ?? '';
      const toText = hyphen[2] ?? '';
      const from = parsePartial(fromText, range);
      const to = parsePartial(toText, range);
      if (from === null) {
        throw unparsable(fromText);
      }
      if (to === null) {
        throw unparsable(toText);
      }
      comparators = desugarHyphen(from, to);
    } else {
      // A loop, not flatMap: Array.prototype.flatMap exists only since Node 11, and
      // the guard must refuse with a reason on Node 10 too (the build lib is es2018).
      comparators = [];
      for (const token of set.replace(OPERATOR_SPACE, '$1$2').split(' ')) {
        const [, sigil, body = ''] = COMPARATOR.exec(token) ?? [];
        const partial = parsePartial(body, range);
        if (partial === null) {
          throw unparsable(token);
        }
        if (sigil === NODE_RANGE_SYNTAX.tilde || sigil === NODE_RANGE_SYNTAX.tildeAlias) {
          comparators.push(...desugarTilde(partial));
        } else if (sigil === NODE_RANGE_SYNTAX.caret) {
          comparators.push(...desugarCaret(partial));
        } else {
          comparators.push(...desugarXRange((sigil as NodeRangeOperator | undefined) ?? null, partial));
        }
      }
    }

    // `>=0.0.0` always holds (in semver it is `*`): it does not count as a bound.
    const bounds = comparators.filter(
      ({ operator, version }) =>
        !(operator === GTE && version[0] === 0 && version[1] === 0 && version[2] === 0),
    );
    if (bounds.length === 0) {
      throw new Error(`the set '${set}' lets any Node version through — no bound is set, in '${range}'`);
    }
    return bounds;
  });
}

/**
 * The same notation in expanded form — only `>=`, `>`, `<=`, `<`, `=` and full
 * versions: `^24.11` → `>=24.11.0 <25.0.0`, `24.x || >=26` → `>=24.0.0 <25.0.0 || >=26.0.0`.
 * For gates that look for the range bounds in the notation text: a partial notation
 * does not contain its X.Y.Z numbers. The refusals are the same as in `parseNodeRange`.
 */
export function normalizeNodeRange(range: string): string {
  return parseNodeRange(range)
    .map((set) => set.map(({ operator, version }) => `${operator}${version.join('.')}`).join(' '))
    .join(` ${NODE_RANGE_SYNTAX.union} `);
}
