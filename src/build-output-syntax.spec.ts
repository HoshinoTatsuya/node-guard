import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { parse } from 'acorn';
import * as ts from 'typescript';

/**
 * Защита выполняется на том Node, который отвергает: вывод сборки обязан
 * разбираться как ES2019 и не звать модули со схемой `node:` (её нет до Node
 * 14.18/16). Проверяется ВЫВОД транспиляции с настройками сборки, а не
 * исходник: синтаксис новее ES2019 TypeScript понижает, а `require("node:…")`
 * оставляет как есть. `lib` сборки ловит в `pnpm typecheck` только API новее
 * ES2020 (`Object.hasOwn`, `findLast`): @types/node подключает lib es2020 сам.
 * API ES2019–ES2020 (`flatMap` — с Node 11, `Object.fromEntries` — с 12) ловит
 * гейт имён в `ext-audit-2.spec.ts`.
 */
const SRC = join(__dirname);
const buildConfig = (): ts.CompilerOptions => {
  const read = ts.readConfigFile(join(__dirname, '..', 'tsconfig.build.json'), ts.sys.readFile);
  return ts.parseJsonConfigFileContent(read.config, ts.sys, join(__dirname, '..')).options;
};
const runtimeFiles = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts') && !file.includes('testing'))
  .sort();

describe('вывод сборки исполним на старом Node', () => {
  it('выборка не выродилась: рантайм-файлы найдены', () => {
    expect(runtimeFiles.length).toBeGreaterThan(4);
  });

  it('сборка: lib es2018 (API новее ES2020 не компилируется; ES2019–2020 — гейт имён)', () => {
    expect(buildConfig().lib).toEqual(['lib.es2018.d.ts']);
  });

  it.each(runtimeFiles)('%s: ES2019 и без require("node:…")', (file) => {
    const source = readFileSync(join(SRC, file), 'utf8');
    const output = ts.transpileModule(source, {
      // Без комментариев: текст правила в комментарии («без require('node:fs')»)
      // иначе ловился бы как вызов.
      compilerOptions: { ...buildConfig(), removeComments: true },
      fileName: file,
    }).outputText;
    expect(() => parse(output, { ecmaVersion: 2019, sourceType: 'script' })).not.toThrow();
    expect(output).not.toMatch(/require\(["']node:/);
  });

  it('контроль: гейт видит запрещённое — require("node:fs") и ES2020 (??)', () => {
    expect(() => parse('const a = b ?? c;', { ecmaVersion: 2019, sourceType: 'script' })).toThrow();
    expect('require("node:fs")').toMatch(/require\(["']node:/);
  });
});
