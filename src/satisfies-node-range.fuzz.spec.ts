import { satisfies, validRange } from 'semver';

import { satisfiesNodeRange } from './satisfies-node-range';

/**
 * Случайные записи диапазонов против оракула semver — закреплённая сверка
 * (прежде — разовый прогон: 20 000 записей × 189 версий, 3 776 409 сравнений,
 * 0 расхождений). Здесь — детерминированный сид и ограниченный размер, чтобы
 * сбой воспроизводился и прогон оставался коротким: 3 000 записей (1 135
 * различных — генератор тот же, что у разового прогона, и он повторяется) ×
 * 117 версий ≈ 133 тыс. сравнений.
 *
 * Для каждой записи: принята нами — ответ совпадает с `semver.satisfies` на
 * каждой версии; отвергнута — semver её тоже не принимает, либо это
 * осознанный отказ («пускает всё» `*` или предрелиз).
 */
const SEED = 12_345;
const RANGES = 3_000;

/** ЛКГ с тем же сидом, что у разового прогона: сбой воспроизводится один в один. */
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

describe(`satisfiesNodeRange против semver на случайных записях (сид ${SEED})`, () => {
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

  it('выборка не выродилась: 117 версий, больше 1000 различных записей, принятые и отказы', () => {
    expect({
      versions: VERSIONS.length,
      distinct: new Set(all).size > 1_000,
      accepted: accepted.length > RANGES / 2,
      refused: refused.length > 0,
    }).toEqual({ versions: 117, distinct: true, accepted: true, refused: true });
  });

  it('принятые записи отвечают как semver на каждой версии', () => {
    const mismatches: string[] = [];
    for (const range of accepted) {
      for (const version of VERSIONS) {
        const ours = satisfiesNodeRange(version, range);
        if (ours !== satisfies(version, range)) {
          mismatches.push(`«${range}» на ${version}: наш ${ours}`);
        }
      }
    }
    expect(mismatches.slice(0, 10)).toEqual([]);
  });

  it('отвергнутые записи — неразборны и для semver или осознанный отказ («пускает всё»)', () => {
    const wrong = refused.filter((range) => {
      const valid = validRange(range);
      return valid !== null && valid !== '*';
    });
    expect(wrong.slice(0, 10)).toEqual([]);
  });
});
