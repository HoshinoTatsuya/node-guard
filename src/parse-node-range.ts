import type { NodeRangeOperator } from './constants/node-range-operator.constant';
import { NODE_RANGE_OPERATOR, NODE_RANGE_SYNTAX } from './constants/node-range-operator.constant';

/** Версия `X.Y.Z` тремя числами. */
export type NodeVersionTuple = readonly [number, number, number];

/** Одно сравнение после раскрытия записи: `>=24.0.0`, `<25.0.0`. */
export interface NodeRangeComparator {
  readonly operator: NodeRangeOperator;
  readonly version: NodeVersionTuple;
}

/** Часть версии: число или подстановка (`x`, `X`, `*`, часть опущена). */
type Part = number | null;
type PartialVersion = readonly [Part, Part, Part];

const { greaterOrEqual: GTE, greater: GT, lessOrEqual: LTE, less: LT, equal: EQ } = NODE_RANGE_OPERATOR;

/** Часть версии без ведущих нулей (как у semver: `024` — не версия) или подстановка. */
const PARTIAL_VERSION = /^v?(0|[1-9]\d*|[xX*])(?:\.(0|[1-9]\d*|[xX*])(?:\.(0|[1-9]\d*|[xX*]))?)?$/;
/** Предрелизная метка или метаданные сборки после полной версии. */
const PRERELEASE_OR_BUILD = /^v?\d+\.\d+\.\d+[-+]/;
/** Оператор и тело сравнения; длинные операторы — раньше коротких. */
const COMPARATOR = /^(~>|~|\^|<=|>=|<|>|=)?(.*)$/;
/** Пробел между оператором и версией (`>= 24`, `~ 24.1`, `^ 24`) — та же запись. */
const OPERATOR_SPACE = /(^| )(~>|~|\^|<=|>=|<|>|=) (?=\S)/g;
/** Диапазон через дефис — весь набор целиком: `18.0.0 - 20.x`. */
const HYPHEN = /^(\S+) - (\S+)$/;
const WHITESPACE = /\s+/g;

/** Ни одна версия: у semver `<0.0.0-0`, для версий без предрелиза — `<0.0.0`. */
const NOTHING: NodeRangeComparator = { operator: LT, version: [0, 0, 0] };

const comparator = (operator: NodeRangeOperator, major: number, minor: number, patch: number) => ({
  operator,
  version: [major, minor, patch] as const,
});

const isWildcard = (id: string): boolean => (NODE_RANGE_SYNTAX.wildcards as readonly string[]).includes(id);

/**
 * `24`, `24.x`, `24.11`, `v24.11.0` → три части; после первой подстановки
 * младшие части не значат ничего (`24.x.3` = `24.x`), как у semver.
 * Не разобралось — null.
 */
function parsePartial(text: string, range: string): PartialVersion | null {
  if (PRERELEASE_OR_BUILD.test(text)) {
    // Предрелизы Node судить по диапазону нечем (версия процесса — всегда
    // X.Y.Z), а сравнение «как у semver» для них — отдельная семантика.
    throw new Error(`предрелизная метка или сборка в диапазоне не поддержаны: '${text}' в '${range}'`);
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
      throw new Error(`часть версии вне безопасного целого: '${text}' в '${range}'`);
    }
    parts.push(value);
  }
  return [parts[0] ?? null, parts[1] ?? null, parts[2] ?? null];
}

/** `24`, `>=24.x`, `<=24.1`, `>*` → сравнения по правилам x-range у semver. */
function desugarXRange(operator: NodeRangeOperator | null, [major, minor, patch]: PartialVersion) {
  if (major === null) {
    // `>*` и `<*` не пускают ничего, `*`, `>=*`, `<=*` — пускают всё.
    return operator === GT || operator === LT ? [NOTHING] : [];
  }
  if (minor === null || patch === null) {
    if (operator === null || operator === EQ) {
      return minor === null
        ? [comparator(GTE, major, 0, 0), comparator(LT, major + 1, 0, 0)]
        : [comparator(GTE, major, minor, 0), comparator(LT, major, minor + 1, 0)];
    }
    if (operator === GT) {
      // `>24` — выше любой 24.x, то есть `>=25.0.0`.
      return minor === null ? [comparator(GTE, major + 1, 0, 0)] : [comparator(GTE, major, minor + 1, 0)];
    }
    if (operator === LTE) {
      // `<=24.1` — любая 24.1.x, то есть `<24.2.0`.
      return minor === null ? [comparator(LT, major + 1, 0, 0)] : [comparator(LT, major, minor + 1, 0)];
    }
    return [comparator(operator, major, minor ?? 0, 0)];
  }
  return [comparator(operator ?? EQ, major, minor, patch)];
}

/** `~X.Y.Z` — до следующего минора; `~X` — до следующего мажора. */
function desugarTilde([major, minor, patch]: PartialVersion) {
  if (major === null) {
    return [];
  }
  if (minor === null) {
    return [comparator(GTE, major, 0, 0), comparator(LT, major + 1, 0, 0)];
  }
  return [comparator(GTE, major, minor, patch ?? 0), comparator(LT, major, minor + 1, 0)];
}

/** `^X.Y.Z` — до следующего мажора; у мажора 0 — до следующей ненулевой части. */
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

/** `A - B`: нижний конец `>=`, верхний — включительно до последней версии B. */
function desugarHyphen([fromMajor, fromMinor, fromPatch]: PartialVersion, to: PartialVersion) {
  // Части после первой подстановки уже null (parsePartial), поэтому `?? 0` —
  // ровно `24` → `>=24.0.0`, `24.1` → `>=24.1.0`.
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
 * Диапазон `engines.node` → наборы сравнений (пускает, если ВСЕ сравнения
 * хотя бы одного набора выполнены). Синтаксис — диапазоны npm semver целиком:
 * `>=`, `>`, `<=`, `<`, `=`, точная и частичная версия (`24`, `24.x`, `24.11`,
 * `v24.0.0`), `~`/`~>`, `^` (в том числе мажор 0), диапазон через дефис
 * (`18.0.0 - 20.x`), наборы через `||`, пробел после оператора.
 * Раскрытие — по правилам semver; совпадение с `semver.satisfies` проверяет
 * тест-оракул на сетке записей и версий.
 *
 * Отказ (бросает), а не «пускает»:
 *  - запись вне синтаксиса — «не смог разобрать» и «пускает» разные ответы;
 *  - пустая запись или пустой набор (`>=24.0.0 ||`) и набор без границ (`*`,
 *    `x`, `>=0.0.0`, `24 || *`): у semver это «пускает всё», а защита
 *    существует ровно для того, чтобы такого не было;
 *  - предрелизная метка (`>=24.0.0-rc.1`): версию процесса судить по ней нечем.
 *
 * Запись разбирается ЦЕЛИКОМ: ответ на мусор не зависит от проверяемой версии.
 */
export function parseNodeRange(range: string): ReadonlyArray<ReadonlyArray<NodeRangeComparator>> {
  const text = range.trim().replace(WHITESPACE, ' ');

  return text.split(NODE_RANGE_SYNTAX.union).map((rawSet) => {
    const set = rawSet.trim();
    if (set === '') {
      throw new Error(`пустой набор в диапазоне '${range}'`);
    }
    const unparsable = (part: string): Error =>
      new Error(`сравнение вне поддерживаемого синтаксиса: '${part}' в '${range}'`);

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
      // Цикл, а не flatMap: Array.prototype.flatMap есть только с Node 11, а
      // защита обязана отказать с причиной и на Node 10 (lib сборки — es2018).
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

    // `>=0.0.0` выполняется всегда (у semver он и есть `*`): границей не считается.
    const bounds = comparators.filter(
      ({ operator, version }) =>
        !(operator === GTE && version[0] === 0 && version[1] === 0 && version[2] === 0),
    );
    if (bounds.length === 0) {
      throw new Error(`набор '${set}' пускает любую версию Node — граница не задана, в '${range}'`);
    }
    return bounds;
  });
}

/**
 * Та же запись в раскрытом виде — только `>=`, `>`, `<=`, `<`, `=` и полные
 * версии: `^24.11` → `>=24.11.0 <25.0.0`, `24.x || >=26` → `>=24.0.0 <25.0.0 || >=26.0.0`.
 * Для гейтов, которые ищут границы диапазона в тексте записи: частичная запись
 * своих чисел X.Y.Z не содержит. Отказы — те же, что у `parseNodeRange`.
 */
export function normalizeNodeRange(range: string): string {
  return parseNodeRange(range)
    .map((set) => set.map(({ operator, version }) => `${operator}${version.join('.')}`).join(' '))
    .join(` ${NODE_RANGE_SYNTAX.union} `);
}
