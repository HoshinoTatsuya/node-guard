# @hoshinotatsuya/node-guard

[![npm](https://img.shields.io/npm/v/@hoshinotatsuya/node-guard.svg)](https://www.npmjs.com/package/@hoshinotatsuya/node-guard)
[![CI](https://github.com/HoshinoTatsuya/node-guard/actions/workflows/ci.yml/badge.svg)](https://github.com/HoshinoTatsuya/node-guard/actions/workflows/ci.yml)

[English version](README.md) · [Changelog](CHANGELOG.md)

Отказ старта процесса Node.js, если его версия вне диапазона `engines.node` **вашего**
`package.json` или среда не подходит (OpenSSL, полный ICU, платформа, архитектура, куча V8 больше
потолка памяти cgroup), — одной понятной строкой в stderr и кодом 1, до загрузки остального
приложения. Плюс отчёт среды одной строкой для первой строки лога и строгий разборщик диапазонов
npm semver, на котором всё держится.

**Зачем.** `engineStrict` и `devEngines.runtime` pnpm/npm проверяют Node только у того, что
запускается через менеджер пакетов. `CMD` образа (`node dist/main.js`), мигратор в compose,
менеджер процессов идут мимо: Node, подменённый в образе, поднял бы прод молча и упал бы позже
посторонней ошибкой в какой-нибудь зависимости.

## Установка

```sh
pnpm add @hoshinotatsuya/node-guard
```

Зависимостей и peer нет. Это **рантайм**-зависимость сервиса.

## Быстрый старт

Задайте `engines.node` в `package.json` (например, `">=24.0.0"`) и сделайте этот модуль первым
импортом каждого входа процесса:

<!-- example: examples/require-supported-node.ts -->
```ts
// src/require-supported-node.ts — imported FIRST by every process entry (main.ts, migrate.ts, worker.ts).
import { assertSupportedNode } from '@hoshinotatsuya/node-guard';

assertSupportedNode({
  // Search for package.json starts from YOUR module; from the package's own directory it would
  // find node_modules/@hoshinotatsuya/node-guard/package.json instead of your engines.
  from: __dirname,
  label: 'api', // refusal: "api: startup cancelled — <reason>" on stderr, exit code 1
  environment: {
    minOpenssl: '3.0.7',
    fullIcu: true,
    platforms: ['linux'],
    arches: ['x64', 'arm64'],
    heapWithinCgroup: true,
  },
});
```

Или, для ES-модулей (Node разбирает и связывает весь статический граф `import` до выполнения
первого модуля, и первый импорт не спасает от синтаксиса новее запущенного Node), — предзагрузкой:

```sh
node --require @hoshinotatsuya/node-guard/preload dist/main.js
NODE_GUARD_LABEL=api node --import @hoshinotatsuya/node-guard/preload dist/main.mjs
```

Вход предзагрузки ищет манифест от каталога главного скрипта (у `node -e` и REPL — от текущего
каталога); метка — `NODE_GUARD_LABEL` (по умолчанию `node`). `NODE_OPTIONS` тоже работает, но
распространяется на все дочерние процессы `node` — задавайте флаг в команде запуска сервиса.

## API

| Экспорт | Назначение |
|---|---|
| `assertSupportedNode({ from, label, environment? })` | проверка и отказ: `<label>: startup cancelled — <причина>` синхронно в дескриптор 2, затем `process.exit(1)` (и когда запись бросила `EAGAIN`/`EPIPE`) |
| `checkSupportedNode({ from, version?, environment?, facts? })` | та же проверка без побочных эффектов: `{ ok: true, manifestPath, range }` или `{ ok: false, reason }`. `version` по умолчанию — `process.versions.node`, `facts` — текущий процесс |
| `@hoshinotatsuya/node-guard/preload` | проверка до загрузки приложения (`--require` / `--import`) |
| `nodeEnvironmentReport(environment?)` | одна строка: `node 24.22.1 (v8 …, openssl 3.0.17, icu 77.1 full) linux/x64, V8 heap 2096 MiB, cgroup 512 MiB, cpus 2` |
| `readNodeEnvironment()` → `NodeEnvironment` | версии, полный ICU, платформа, архитектура, потолок кучи V8, потолок памяти cgroup, доступные ядра |
| `nodeEnvironmentReasons(requirements, facts)` | причины, по которым среда не выполняет `NodeEnvironmentRequirements` (пусто — выполняет) |
| `readCgroupMemoryLimit(read?)` | потолок памяти своей cgroup процесса (v2 — наименьший `memory.max` её и предков; v1 — `hierarchical_memory_limit`), `null` — потолка нет или не Linux |
| `detectFullIcu()` | полный ICU — по результату форматирования неанглийского месяца |
| `satisfiesNodeRange(version, range)` | входит ли `X.Y.Z` в диапазон; бросает на неразборной записи и записи без границ |
| `parseNodeRange(range)`, `normalizeNodeRange(range)` | запись — наборами сравнений с полными версиями / нормализованной строкой |
| `unsupportedNodeReason(version, manifestText, manifestPath)` | причина по одному манифесту, `null` — поддерживается (для гейтов) |
| `NODE_RANGE_OPERATOR` | замороженный словарь операторов |

`environment` (`NodeEnvironmentRequirements`), все поля необязательны:

| Поле | Отказ, когда |
|---|---|
| `minOpenssl` (`'3.0'`, `'3.0.7'`, `'1.1.1w'`) | OpenSSL ниже (покомпонентно) или сборка без crypto |
| `fullIcu: true` | small ICU или нет `Intl` (даты молча форматировались бы по-английски) |
| `platforms` (`['linux']`) | `process.platform` вне списка |
| `arches` (`['x64', 'arm64']`) | `process.arch` вне списка (нативный модуль чужой архитектуры падает посреди работы) |
| `heapWithinCgroup: true` | потолок кучи V8 больше потолка памяти cgroup (сборщик мусора не успеет до OOM-killer); потолка cgroup нет — выполнено |

Пустой список и `minOpenssl` не той формы — исключение: опечатка не выключает требование молча.

<!-- example: examples/health.ts -->
```ts
// The same check without side effects — for health endpoints, gates and tests — plus the startup report line.
import { checkSupportedNode, nodeEnvironmentReport } from '@hoshinotatsuya/node-guard';

console.log(nodeEnvironmentReport());
// node 24.22.1 (v8 13.6.233.10, openssl 3.0.17, icu 77.1 full) linux/x64, V8 heap 2096 MiB, cgroup 512 MiB, cpus 2

const check = checkSupportedNode({ from: __dirname, version: '22.11.0' });
if (check.ok) {
  console.log(`engines.node "${check.range}" from ${check.manifestPath} accepts 22.11.0`);
} else {
  console.log(`refused: ${check.reason}`);
}
```

<!-- example: examples/ranges.ts -->
```ts
// The range parser behind the check: full npm semver syntax, strict about what it cannot express.
import { normalizeNodeRange, parseNodeRange, satisfiesNodeRange } from '@hoshinotatsuya/node-guard';

satisfiesNodeRange('24.11.0', '^24.11'); // true
satisfiesNodeRange('25.0.0', '>=24.0.0 <25'); // false
normalizeNodeRange('24.x || >=26'); // '>=24.0.0 <25.0.0 || >=26.0.0'
parseNodeRange('~24.1'); // [[{ operator: '>=', version: [24, 1, 0] }, { operator: '<', version: [24, 2, 0] }]]

try {
  satisfiesNodeRange('24.0.0', '*'); // a range without bounds would accept everything
} catch (error) {
  console.log((error as Error).message);
}
```

### Какой манифест судит

Ближайший `package.json` выше `from`, в котором **задан** `engines.node`; пакет рабочего
пространства без engines пропускается. Подъём останавливается отказом: на манифесте, который не
читается или неверной формы; на корне рабочего пространства (`workspaces`, `pnpm-workspace.yaml`,
`lerna.json`, `rush.json`, в том числе в каталоге без `package.json`) без engines; на корне
репозитория (`.git` — каталог или файл) без engines; на корне ФС. Манифест выше вашего репозитория
принадлежит чему-то другому (домашнему каталогу, соседнему проекту) и не решает ничего. Одного
`devEngines.runtime` мало (он описывает среду разработки) — причина говорит именно это.

## Синтаксис диапазонов

Весь синтаксис диапазонов npm semver: `~`/`~>`, `^` (и `^0.x` по правилам semver), `x`/`X`/`*` в
любой части, частичные версии (`24`, `>=24`, `24.11`, `v24.0.0`), дефис (`18.0.0 - 20.x`), наборы
`||`, пробел после оператора. На каждой принимаемой записи ответ совпадает с `semver.satisfies`
(оракул ≈4 700 записей × 23 версии и закреплённый сидом фазз 3 000 записей × 117 версий в наборе
тестов). **Бросает** там, где semver ответил бы «пускает всё» или молча «нет»: пустая запись и
пустой набор (`>=24.0.0 ||`), набор без границ (`*`, `x`, `>=0`, `24 || *`), предрелизная метка и
сборка в записи, ведущий ноль, формы, которые semver принимает лишь побочным эффектом своих
регулярок (`>==24`). `>0.0.0` принимается (граница есть) и фактически выключает защиту — пишите
настоящую нижнюю границу.

## Гарантии и пределы

- **Сборка выполняется на старом Node.** Защита обязана выполниться на том Node, на котором
  откажет: вывод — ES2019, импорты без схемы `node:`, без API новее Node 10 (гейт синтаксиса и имён
  API по выводу сборки). Проверено: собранный пакет на Node 16.20.2 отказывает с причиной и кодом 1;
  Node 10 — эмуляцией (API ES2019+ удалены), а не настоящим Node 10.
- Предрелизные и ночные сборки Node (`25.0.0-pre`, `24.0.0-rc.1`) отвергаются намеренно, как
  `semver.satisfies` без `includePrerelease`.
- cgroup v1 проверен только таблицей файлов, не на настоящем хосте v1; v2 — в контейнерах (Node 24
  и 26, в том числе `--cgroupns=host`).
- Ядра — `os.availableParallelism()` (на Node 24+ учитывает квоту CPU).
- Причины отказа и отчёт среды — на английском.

## Поведение при отказе

Fail-closed: нет манифеста, не JSON, `engines` не объект, `engines.node` не задан или не
разбирается, OpenSSL или ICU не определить, «странное» значение в требованиях (без прототипа, с
бросающим `toString`, BigInt, цикл) — отказ со своей причиной, а не пропуск и не `TypeError` вместо
причины.

## Совместимость

- Пакет для Node.js ≥ 24 (`engines`); рантайм-код сам выполняется на Node 10+, чтобы отказать
  старым версиям.
- Проверено на Node 24 и 26; Linux (контейнеры `node:24/26-bookworm-slim`) и macOS.

## Разработка и тесты

```sh
pnpm install
pnpm run typecheck   # tsc, конфиг сборки с lib ES2018, examples/*.ts, цитаты README равны examples
pnpm run lint        # biome
pnpm test            # все спеки через jest-groups: группы ≤300 тестов, ≤2 воркера
pnpm build && pnpm run env:docker   # необязательно: отчёт среды в Linux-контейнере (нужен Docker)
```

## Безопасность

Об уязвимостях сообщайте закрыто, как описано в [SECURITY.md](./SECURITY.md); пожалуйста, не открывайте для этого публичный issue.

## Лицензия

[MIT](LICENSE) © 2026 Hoshino Tatsuya
