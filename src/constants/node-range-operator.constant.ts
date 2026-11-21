import { deepFreeze } from '../deep-freeze';

/**
 * Операторы сравнения, к которым сводится любая запись диапазона
 * (`parseNodeRange`): `~`, `^`, `x`, частичные версии и диапазоны через дефис
 * раскрываются в пары этих сравнений по семантике semver.
 */
export const NODE_RANGE_OPERATOR = {
  greaterOrEqual: '>=',
  greater: '>',
  lessOrEqual: '<=',
  less: '<',
  equal: '=',
} as const;

export type NodeRangeOperator = (typeof NODE_RANGE_OPERATOR)[keyof typeof NODE_RANGE_OPERATOR];

/** Синтаксис записи диапазона: то, с чем сравнивает разборщик. */
export const NODE_RANGE_SYNTAX = {
  /** Наборы диапазона: `A || B` — пускает, если пускает любой. */
  union: '||',
  /** `~X.Y.Z` — до следующего минора; `~>` — тот же оператор. */
  tilde: '~',
  tildeAlias: '~>',
  /** `^X.Y.Z` — до следующего мажора (у мажора 0 — уже). */
  caret: '^',
  /** Подстановка в части версии: `24.x`, `24.X`, `24.*`. */
  wildcards: ['x', 'X', '*'],
} as const;

deepFreeze(NODE_RANGE_OPERATOR);
deepFreeze(NODE_RANGE_SYNTAX);
