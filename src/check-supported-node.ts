// Без схемы `node:`: require('node:fs') есть только с Node 14.18/16, а защита
// обязана выполниться и отказать с причиной на том Node, который отвергает.
// biome-ignore lint/style/useNodejsImportProtocol: см. комментарий выше
import { existsSync, readFileSync } from 'fs';
// biome-ignore lint/style/useNodejsImportProtocol: см. комментарий выше
import { dirname, join, resolve } from 'path';

import { nodeEnvironmentReasons } from './node-environment-reasons';
import { readNodeEnvironment } from './read-node-environment';
import type { NodeEnvironment } from './types/node-environment.type';
import type { NodeEnvironmentRequirements } from './types/node-environment-requirements.type';
import { unsupportedNodeReason } from './unsupported-node-reason';

/** Признаки корня рабочего пространства: выше него манифесты — уже не наши. */
const WORKSPACE_ROOT_MARKERS = ['pnpm-workspace.yaml', 'lerna.json', 'rush.json'] as const;
/** Корень репозитория: `.git` — каталог, у worktree и подмодуля — файл. */
const REPOSITORY_ROOT_MARKER = '.git';

/** Итог проверки: можно ли стартовать на этой версии Node. */
export type SupportedNodeCheck =
  | { readonly ok: true; readonly manifestPath: string; readonly range: string }
  | { readonly ok: false; readonly reason: string };

export interface SupportedNodeCheckOptions {
  /** Каталог, от которого ищется манифест: `__dirname` модуля ПРОЕКТА. */
  readonly from: string;
  /** Проверяемая версия `X.Y.Z`; по умолчанию — `process.versions.node`. */
  readonly version?: string;
  /** Требования к среде шире версии: OpenSSL, полный ICU, платформа, архитектура. */
  readonly environment?: NodeEnvironmentRequirements;
  /** Среда для проверки требований; по умолчанию — текущего процесса. */
  readonly facts?: Pick<NodeEnvironment, 'openssl' | 'icu' | 'fullIcu' | 'platform' | 'arch'> &
    Partial<Pick<NodeEnvironment, 'heapLimitBytes' | 'cgroupMemoryBytes'>>;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Проверка без побочных эффектов: ни записи в stderr, ни `process.exit` — для
 * гейтов, health-эндпоинтов и тестов. `assertSupportedNode` — та же проверка
 * плюс отказ старта.
 *
 * Манифест — ближайший package.json выше `from`, в котором ЗАДАН
 * `engines.node`. В монорепозитории пакет рабочего пространства обычно engines
 * не пишет — его задаёт корень; ближайший манифест без engines пропускается,
 * а не превращается в отказ «engines.node не задан» у пакета, где его и не
 * должно быть. Подъём останавливается:
 *  - на манифесте с `engines.node` — его диапазон и судит (ближайший выигрывает);
 *  - на манифесте, который не читается, не JSON или с `engines` неверной формы —
 *    ОТКАЗ: «не смогли прочитать» не означает «engines там нет»;
 *  - на корне рабочего пространства (`workspaces` в манифесте,
 *    `pnpm-workspace.yaml`, `lerna.json`, `rush.json` — в том числе в каталоге
 *    без package.json) без engines —
 *    отказ: манифест ВЫШЕ корня репозитория принадлежит чему-то другому
 *    (домашнему каталогу, соседнему проекту), и судить по нему нельзя;
 *  - на корне репозитория (`.git` рядом) без engines — отказ по той же причине:
 *    репозиторий без признаков рабочего пространства иначе отдавал бы решение
 *    манифесту домашнего каталога;
 *  - на корне файловой системы — отказ.
 *
 * `from` передаёт ПРОЕКТ: поиск от каталога пакета нашёл бы
 * `node_modules/@hoshinotatsuya/node-guard/package.json`.
 */
export function checkSupportedNode(options: SupportedNodeCheckOptions): SupportedNodeCheck {
  const version = options.version ?? process.versions.node;
  // Относительный путь: dirname('.') === '.', и подъём остановился бы на нём.
  const from = resolve(options.from);
  const skipped: string[] = [];
  /** Манифесты, где вместо engines.node задан только devEngines.runtime. */
  const devEnginesOnly: string[] = [];
  /** Подсказка к отказу: devEngines.runtime описывает среду разработки, а не старта. */
  const devEnginesHint = (): string =>
    devEnginesOnly.length === 0
      ? ''
      : `; в ${devEnginesOnly.join(', ')} задан только devEngines.runtime — он описывает среду разработки (pnpm/npm), для проверки старта нужен engines.node`;
  const refuseAtWorkspaceRoot = (directory: string): SupportedNodeCheck => ({
    ok: false,
    reason: `engines.node не задан ни в одном package.json от ${from} до корня рабочего пространства ${directory}${skipped.length > 0 ? ` (проверены: ${skipped.join(', ')})` : ''} — поддерживаемую версию Node не определить${devEnginesHint()}`,
  });

  for (let directory = from; ; directory = dirname(directory)) {
    const manifestPath = join(directory, 'package.json');
    if (existsSync(manifestPath)) {
      let text: string;
      let manifest: unknown;
      try {
        text = readFileSync(manifestPath, 'utf8');
      } catch (error) {
        return { ok: false, reason: `${manifestPath}: не прочитать (${messageOf(error)})` };
      }
      try {
        manifest = JSON.parse(text);
      } catch {
        // Причину «не JSON» формулирует unsupportedNodeReason — одна на всех.
        return { ok: false, reason: unsupportedNodeReason(version, text, manifestPath) ?? manifestPath };
      }
      const engines = isObject(manifest) ? manifest.engines : undefined;
      const declared = engines !== undefined && (!isObject(engines) || engines.node !== undefined);
      if (!isObject(manifest) || declared) {
        // Манифест не объект или engines задан (в том числе неверной формы) —
        // судит он: пропуск сделал бы «не смогли разобрать» «поищем выше».
        const reason = unsupportedNodeReason(version, text, manifestPath);
        if (reason !== null) {
          return { ok: false, reason };
        }
        const environmentReasons =
          options.environment === undefined
            ? []
            : nodeEnvironmentReasons(options.environment, options.facts ?? readNodeEnvironment());
        return environmentReasons.length === 0
          ? { ok: true, manifestPath, range: String(isObject(engines) ? engines.node : '') }
          : { ok: false, reason: `среда не подходит: ${environmentReasons.join('; ')}` };
      }
      skipped.push(manifestPath);
      if (isObject(manifest.devEngines) && manifest.devEngines.runtime !== undefined) {
        devEnginesOnly.push(manifestPath);
      }
      if (manifest.workspaces !== undefined) {
        return refuseAtWorkspaceRoot(directory);
      }
    }
    // Признак корня рабочего пространства — и в каталоге БЕЗ package.json
    // (`pnpm-workspace.yaml` в корне без манифеста): выше него манифесты чужие.
    if (WORKSPACE_ROOT_MARKERS.some((marker) => existsSync(join(directory, marker)))) {
      return refuseAtWorkspaceRoot(directory);
    }
    if (existsSync(join(directory, REPOSITORY_ROOT_MARKER))) {
      return {
        ok: false,
        reason: `engines.node не задан ни в одном package.json от ${from} до корня репозитория ${directory}${skipped.length > 0 ? ` (проверены: ${skipped.join(', ')})` : ''} — поддерживаемую версию Node не определить${devEnginesHint()}`,
      };
    }
    if (dirname(directory) === directory) {
      break;
    }
  }

  return {
    ok: false,
    reason:
      skipped.length === 0
        ? `package.json не найден ни в одном каталоге выше ${from} — поддерживаемую версию Node не определить`
        : `engines.node не задан ни в одном package.json выше ${from} (проверены: ${skipped.join(', ')}) — поддерживаемую версию Node не определить${devEnginesHint()}`,
  };
}
