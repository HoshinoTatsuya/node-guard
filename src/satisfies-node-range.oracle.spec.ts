import { satisfies, validRange } from 'semver';

import { satisfiesNodeRange } from './satisfies-node-range';

/**
 * Оракул — пакет semver (только в тестах: в рантайме пустая запись и `*` у него
 * — «пускает всё», см. README). Сетка — записи × версии:
 *  - запись, которую наш разборщик ПРИНИМАЕТ, отвечает как `semver.satisfies`
 *    на каждой версии сетки;
 *  - запись, которую он ОТВЕРГАЕТ, отвергает и semver (`validRange` → null),
 *    либо это осознанный отказ: semver считает её «пускает всё» (`*`), либо
 *    в ней предрелизная метка. Иначе отказ на валидной записи был бы незаметен.
 * Такой тест ловит расхождения вроде прежнего `^0.x`, которых не видно на
 * точечных примерах (внешний аудит 13.11.2026).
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
  // Пары внутри набора, объединения, диапазоны через дефис.
  ...comparators.flatMap((a) => comparators.filter((_, i) => i % 11 === 0).map((b) => `${a} ${b}`)),
  ...comparators
    .filter((_, i) => i % 7 === 0)
    .flatMap((a) => comparators.filter((_, i) => i % 13 === 0).map((b) => `${a} || ${b}`)),
  ...PARTIALS.flatMap((a) => PARTIALS.map((b) => `${a} - ${b}`)),
  // Пробел после оператора и прочие формы записи.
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

/** Предрелизная метка или сборка после версии: `24.0.0-rc.1`, `24.0.0+build`. */
const PRERELEASE = /\d[-+][0-9A-Za-z]/;

describe('satisfiesNodeRange совпадает с semver', () => {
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

  it('выборка не выродилась: много принятых записей и отказы каждого вида', () => {
    expect(accepted.length).toBeGreaterThan(1500);
    expect(refused.filter((range) => validRange(range) === null).length).toBeGreaterThan(50);
    expect(refused.filter((range) => validRange(range) === '*').length).toBeGreaterThan(20);
    expect(refused.filter((range) => PRERELEASE.test(range)).length).toBeGreaterThan(20);
  });

  it('принятая запись × каждая версия — тот же ответ, что у semver', () => {
    const mismatches: string[] = [];
    for (const range of accepted) {
      for (const version of VERSIONS) {
        const ours = satisfiesNodeRange(version, range);
        const theirs = satisfies(version, range);
        if (ours !== theirs) {
          mismatches.push(`«${range}» ${version}: наш ${ours}, semver ${theirs}`);
        }
      }
    }
    expect(mismatches).toEqual([]);
  });

  it('отвергнутая запись — неразборная и для semver, либо осознанный отказ', () => {
    const unexplained = refused.filter(
      (range) => validRange(range) !== null && validRange(range) !== '*' && !PRERELEASE.test(range),
    );
    expect(unexplained.map((range) => `«${range}» → semver «${validRange(range)}»`)).toEqual([]);
  });
});
