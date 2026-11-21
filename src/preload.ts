// Без схемы `node:` — защита выполняется и на старом Node (см. check-supported-node.ts).
// biome-ignore lint/style/useNodejsImportProtocol: см. комментарий выше
import { dirname } from 'path';

import { assertSupportedNode } from './assert-supported-node';

/**
 * Вход для предзагрузки: `node --require @hoshinotatsuya/node-guard/preload main.js`
 * (или `--import`, или `NODE_OPTIONS`). Проверка выполняется ДО загрузки
 * приложения. Первый импорт входа этого не даёт в ES-модулях: Node разбирает
 * и связывает ВЕСЬ статический граф `import` до выполнения первого модуля, и
 * синтаксис новее старого Node где угодно в графе роняет процесс SyntaxError'ом
 * раньше проверки (замер: `import './guard.mjs'; import './bad.mjs'` — guard не
 * выполняется).
 *
 * Манифест ищется от каталога главного скрипта (`process.argv[1]`, Node уже
 * сделал его абсолютным), без скрипта (`node -e`, REPL) — от текущего каталога.
 * Метка в строке отказа — `NODE_GUARD_LABEL`, по умолчанию `node`.
 */
const main = process.argv[1];
assertSupportedNode({
  from: typeof main === 'string' && main !== '' ? dirname(main) : process.cwd(),
  label: process.env.NODE_GUARD_LABEL || 'node',
});
