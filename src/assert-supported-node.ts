// Без схемы `node:` — см. check-supported-node.ts.
// biome-ignore lint/style/useNodejsImportProtocol: защита выполняется на старом Node
import { writeSync } from 'fs';

import { checkSupportedNode } from './check-supported-node';
import type { NodeEnvironmentRequirements } from './types/node-environment-requirements.type';

/**
 * Отказ старта процесса на Node вне `engines.node` манифеста сервиса: строка
 * в stderr и код 1. Зовётся из модуля с побочным эффектом, который входы
 * процесса импортируют ПЕРВЫМ: всё ниже на неподходящем Node не загружается
 * вовсе, и отказ звучит своей причиной, а не падением случайной зависимости.
 *
 * Сама проверка — `checkSupportedNode` (без побочных эффектов): манифест —
 * ближайший package.json выше `from`, в котором задан `engines.node`; в
 * монорепозитории пакет без engines пропускается до корня рабочего
 * пространства. `from` передаёт ПРОЕКТ (`__dirname` своего модуля): у пакета
 * свой package.json, и поиск от его собственного каталога нашёл бы
 * `node_modules/@hoshinotatsuya/node-guard/package.json` — engines пакета вместо
 * engines сервиса.
 *
 * Не нашли манифест — отказ: без него поддерживаемую версию не определить.
 * `label` — имя сервиса в строке отказа (`APP: запуск отменён — …`).
 *
 * Сборка пакета — ES2019: модуль обязан выполниться и на том Node, на котором
 * он откажет; синтаксис новее сорвал бы отказ ошибкой разбора.
 */
export function assertSupportedNode(options: {
  readonly from: string;
  readonly label: string;
  /** Требования к среде шире версии (OpenSSL, полный ICU, платформа, архитектура). */
  readonly environment?: NodeEnvironmentRequirements;
}): void {
  const result = checkSupportedNode(
    options.environment === undefined
      ? { from: options.from }
      : { from: options.from, environment: options.environment },
  );
  if (!result.ok) {
    try {
      // Синхронно: в пайп (docker без TTY, systemd) process.stderr пишет
      // асинхронно, и process.exit сразу следом мог оборвать запись.
      writeSync(2, `${options.label}: запуск отменён — ${result.reason}\n`);
    } finally {
      // Запись может бросить (EAGAIN у неблокирующего stderr, EPIPE у закрытого
      // пайпа) — отказ старта важнее строки о нём: код 1 в любом случае.
      process.exit(1);
    }
  }
}
