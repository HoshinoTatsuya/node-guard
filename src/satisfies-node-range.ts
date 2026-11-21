import { NODE_RANGE_OPERATOR } from './constants/node-range-operator.constant';
import type { NodeVersionTuple } from './parse-node-range';
import { parseNodeRange } from './parse-node-range';

const NODE_VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

const compare = (a: NodeVersionTuple, b: NodeVersionTuple): number =>
  a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/**
 * Входит ли версия node (`X.Y.Z`) в диапазон `engines.node`. Синтаксис —
 * диапазоны npm semver целиком (`~`, `^`, `x`/`X`/`*`, частичные версии,
 * диапазоны через дефис, `||`), разбор — `parseNodeRange`.
 *
 * Своя реализация, а не пакет semver в рантайме: semver на пустой записи,
 * `*` и `>=24.0.0 ||` отвечает «пускает всё», а неразборную запись молча
 * считает «не пускает». Здесь и то и другое — ОТКАЗ (бросает): «не смог
 * разобрать», «граница не задана» и «версия вне диапазона» — разные ответы.
 * Совпадение с semver на принимаемых записях проверяет тест-оракул.
 *
 * Один разборщик на всех, кто судит об engines: отказ старта
 * (`assertSupportedNode`) и гейты (`node-version-floor` в `@hoshinotatsuya/arch-gates`,
 * проектные гейты поддержки Node клиентским пакетом). Второй разборщик
 * разошёлся бы с первым ровно на той записи, которую один пускает, а другой —
 * нет. Прежде — самописные `NodeRuntime.satisfiesRange` и копия в arch-gates
 * 0.3.0.
 */
export function satisfiesNodeRange(version: string, range: string): boolean {
  const match = NODE_VERSION.exec(version);
  if (match === null) {
    throw new Error(`не версия X.Y.Z: '${version}'`);
  }
  const target: NodeVersionTuple = [Number(match[1]), Number(match[2]), Number(match[3])];

  // Сначала разбирается ВСЯ запись, потом считается: иначе ответ на мусор
  // зависел бы от версии (мусор после выполненного `||` не замечался бы вовсе).
  return parseNodeRange(range).some((set) =>
    set.every(({ operator, version: bound }) => {
      const order = compare(target, bound);
      switch (operator) {
        case NODE_RANGE_OPERATOR.greaterOrEqual:
          return order >= 0;
        case NODE_RANGE_OPERATOR.greater:
          return order > 0;
        case NODE_RANGE_OPERATOR.lessOrEqual:
          return order <= 0;
        case NODE_RANGE_OPERATOR.less:
          return order < 0;
        default:
          return order === 0;
      }
    }),
  );
}
