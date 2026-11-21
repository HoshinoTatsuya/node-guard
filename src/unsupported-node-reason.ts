import { satisfiesNodeRange } from './satisfies-node-range';

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Вид значения для причины отказа: `null` и массив — отдельно от `object`. */
const kindOf = (value: unknown): string => {
  if (value === null) {
    return 'null';
  }
  return Array.isArray(value) ? 'массив' : typeof value;
};

/**
 * Почему процесс не должен стартовать на версии node `version` (`X.Y.Z`), или
 * `null`, если она входит в `engines.node` манифеста.
 *
 * Та же проверка, что делает pnpm с `engineStrict` / `devEngines.runtime`, —
 * но для запуска `node` напрямую, мимо pnpm (CMD образа, мигратор в compose,
 * pm2). Там pnpm не участвует, и Node, подменённый в образе любым способом,
 * поднял бы прод без единой строки в логе.
 *
 * «Не смогли определить» — отказ, а не пропуск: манифест не JSON или не
 * объект, `engines` не объект, `engines.node` не задан, диапазон или версия вне
 * разбираемого синтаксиса — у каждого своя причина в ответе.
 */
export function unsupportedNodeReason(
  version: string,
  manifestText: string,
  manifestPath: string,
): string | null {
  let manifest: unknown;
  try {
    manifest = JSON.parse(manifestText);
  } catch (error) {
    return `${manifestPath}: не JSON (${error instanceof Error ? error.message : String(error)})`;
  }
  // Форма — до поля: у строки и массива `.engines` / `.node` — undefined, и
  // причиной выходило «engines.node не задан», хотя он задан, но не той формы.
  if (!isPlainObject(manifest)) {
    return `${manifestPath}: манифест не объект (${kindOf(manifest)}) — поддерживаемую версию Node не определить`;
  }
  const { engines } = manifest;
  if (engines !== undefined && !isPlainObject(engines)) {
    return `${manifestPath}: engines не объект (${kindOf(engines)}) — ожидается { "node": "<диапазон>" }, поддерживаемую версию Node не определить`;
  }
  const range = engines?.node;
  if (range === undefined) {
    return `${manifestPath}: engines.node не задан — поддерживаемую версию Node не определить`;
  }
  if (typeof range !== 'string') {
    return `${manifestPath}: engines.node не задан строкой (${range === null ? 'null' : typeof range}) — поддерживаемую версию Node не определить`;
  }
  if (typeof version !== 'string') {
    // Проверка регуляркой привела бы значение к строке — и на значении без
    // прототипа бросила бы TypeError вместо причины.
    return `Node версии не строкой (${kindOf(version)}) — она не сверяется с engines.node «${range}» (${manifestPath})`;
  }
  if (/^\d+\.\d+\.\d+[-+]/.test(version)) {
    // Не «не разобрать»: версия разобрана, но с меткой — и не входит ни в один
    // диапазон без метки (как у semver.satisfies без includePrerelease).
    return `Node ${version} — предрелизная или ночная сборка: она не входит в engines.node «${range}» (${manifestPath}), диапазоны без метки предрелизы не пускают`;
  }
  try {
    return satisfiesNodeRange(version, range)
      ? null
      : `Node ${version} не входит в engines.node «${range}» (${manifestPath})`;
  } catch (error) {
    return `${manifestPath}: engines.node «${range}» против Node ${version} не разобрать (${error instanceof Error ? error.message : String(error)})`;
  }
}
