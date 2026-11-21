import { compareOpensslVersions } from './compare-openssl-versions';
import { opensslVersion } from './openssl-version';
import type { NodeEnvironment } from './types/node-environment.type';
import type { NodeEnvironmentRequirements } from './types/node-environment-requirements.type';
import { valueText } from './value-text';

/**
 * Почему среда не подходит — по причине на каждое невыполненное требование;
 * пустой список — подходит. Опечатка в требованиях (OpenSSL не `X.Y[.Z[буквы]]`,
 * пустой список платформ) — исключение: молча пропущенное требование хуже
 * отказа. «Не смогли определить» (сборка без crypto или без Intl, нет фактов о
 * памяти при `heapWithinCgroup`) — отказ.
 */
export function nodeEnvironmentReasons(
  requirements: NodeEnvironmentRequirements,
  environment: Pick<NodeEnvironment, 'openssl' | 'icu' | 'fullIcu' | 'platform' | 'arch'> &
    Partial<Pick<NodeEnvironment, 'heapLimitBytes' | 'cgroupMemoryBytes'>>,
): string[] {
  const reasons: string[] = [];
  // Текст значения настройки для отказа: JSON.stringify бросает на BigInt,
  // цикле и бросающем toJSON — и «опечатка в требованиях» стала бы TypeError.
  const shown = (value: unknown): string => {
    try {
      return String(JSON.stringify(value));
    } catch {
      return valueText(value);
    }
  };
  const { platforms, arches } = requirements;
  for (const [name, list] of [
    ['platforms', platforms],
    ['arches', arches],
  ] as const) {
    if (list !== undefined && (!Array.isArray(list) || list.length === 0)) {
      // Пустой список — не «без ограничений», а опечатка в настройках.
      throw new Error(`${name} — непустой список, получено ${shown(list)}`);
    }
  }
  if (requirements.minOpenssl !== undefined) {
    const floor =
      typeof requirements.minOpenssl === 'string' &&
      /^\d+\.\d+(\.\d+[a-z]{0,2})?$/.test(requirements.minOpenssl)
        ? opensslVersion(requirements.minOpenssl)
        : null;
    if (floor === null) {
      throw new Error(
        `minOpenssl — версия X.Y, X.Y.Z или X.Y.Z с буквенным патчем (1.1.1w), получено «${valueText(requirements.minOpenssl)}»`,
      );
    }
    const actual = typeof environment.openssl === 'string' ? opensslVersion(environment.openssl) : null;
    if (actual === null) {
      reasons.push(
        `версию OpenSSL не определить («${valueText(environment.openssl)}»), требуется ≥ ${requirements.minOpenssl}`,
      );
    } else if (compareOpensslVersions(actual, floor) < 0) {
      reasons.push(`OpenSSL ${String(environment.openssl)} ниже требуемого ${requirements.minOpenssl}`);
    }
  }
  if (requirements.fullIcu === true && !environment.fullIcu) {
    reasons.push(
      environment.icu === undefined
        ? 'Node собран без ICU (Intl), требуется полный ICU'
        : `ICU ${environment.icu} без полных данных (small-icu): локали, кроме английской, недоступны`,
    );
  }
  if (platforms !== undefined && platforms.indexOf(environment.platform) < 0) {
    reasons.push(
      `платформа ${environment.platform} вне разрешённых (${platforms.map(valueText).join(', ')})`,
    );
  }
  if (arches !== undefined && arches.indexOf(environment.arch) < 0) {
    reasons.push(`архитектура ${environment.arch} вне разрешённых (${arches.map(valueText).join(', ')})`);
  }
  if (requirements.heapWithinCgroup === true) {
    const { heapLimitBytes, cgroupMemoryBytes } = environment;
    if (heapLimitBytes === undefined || cgroupMemoryBytes === undefined) {
      reasons.push(
        'потолок кучи V8 и cgroup не определить (нет фактов о памяти), требуется heapWithinCgroup',
      );
    } else if (cgroupMemoryBytes !== null && heapLimitBytes > cgroupMemoryBytes) {
      const MIB = 1024 * 1024;
      reasons.push(
        `куча V8 ${Math.round(heapLimitBytes / MIB)} МиБ больше потолка cgroup ${Math.round(cgroupMemoryBytes / MIB)} МиБ: ` +
          'сборщик мусора не успеет до OOM-killer — задайте --max-old-space-size меньше потолка',
      );
    }
  }
  return reasons;
}
