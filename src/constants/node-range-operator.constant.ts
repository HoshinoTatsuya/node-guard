import { deepFreeze } from '../deep-freeze';

/**
 * The comparison operators any range notation is reduced to
 * (`parseNodeRange`): `~`, `^`, `x`, partial versions and hyphen ranges
 * are expanded into pairs of these comparisons by the semver semantics.
 */
export const NODE_RANGE_OPERATOR = {
  greaterOrEqual: '>=',
  greater: '>',
  lessOrEqual: '<=',
  less: '<',
  equal: '=',
} as const;

export type NodeRangeOperator = (typeof NODE_RANGE_OPERATOR)[keyof typeof NODE_RANGE_OPERATOR];

/** The range notation syntax: what the parser compares against. */
export const NODE_RANGE_SYNTAX = {
  /** Range sets: `A || B` lets a version through if any of them does. */
  union: '||',
  /** `~X.Y.Z` — up to the next minor; `~>` is the same operator. */
  tilde: '~',
  tildeAlias: '~>',
  /** `^X.Y.Z` — up to the next major (narrower with major 0). */
  caret: '^',
  /** A wildcard in a version part: `24.x`, `24.X`, `24.*`. */
  wildcards: ['x', 'X', '*'],
} as const;

deepFreeze(NODE_RANGE_OPERATOR);
deepFreeze(NODE_RANGE_SYNTAX);
