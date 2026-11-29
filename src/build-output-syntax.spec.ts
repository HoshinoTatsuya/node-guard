import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { parse } from 'acorn';
import * as ts from 'typescript';

/**
 * The guard runs on the very Node it rejects: the build output must
 * parse as ES2019 and must not call modules with the `node:` scheme (it does not exist before Node
 * 14.18/16). The transpilation OUTPUT with the build settings is checked, not the
 * source: TypeScript lowers syntax newer than ES2019, but leaves `require("node:…")`
 * as is. The build `lib` catches in `pnpm typecheck` only APIs newer than
 * ES2020 (`Object.hasOwn`, `findLast`): @types/node pulls in lib es2020 by itself.
 * ES2019–ES2020 APIs (`flatMap` — since Node 11, `Object.fromEntries` — since 12) are caught by
 * the name gate in `ext-audit-2.spec.ts`.
 */
const SRC = join(__dirname);
const buildConfig = (): ts.CompilerOptions => {
  const read = ts.readConfigFile(join(__dirname, '..', 'tsconfig.build.json'), ts.sys.readFile);
  return ts.parseJsonConfigFileContent(read.config, ts.sys, join(__dirname, '..')).options;
};
const runtimeFiles = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts') && !file.includes('testing'))
  .sort();

describe('the build output is executable on an old Node', () => {
  it('the sample did not degenerate: the runtime files are found', () => {
    expect(runtimeFiles.length).toBeGreaterThan(4);
  });

  it('the build: lib es2018 (APIs newer than ES2020 do not compile; ES2019–2020 — the name gate)', () => {
    expect(buildConfig().lib).toEqual(['lib.es2018.d.ts']);
  });

  it.each(runtimeFiles)('%s: ES2019 and without require("node:…")', (file) => {
    const source = readFileSync(join(SRC, file), 'utf8');
    const output = ts.transpileModule(source, {
      // Without comments: the rule text in a comment ("without require('node:fs')")
      // would otherwise be caught as a call.
      compilerOptions: { ...buildConfig(), removeComments: true },
      fileName: file,
    }).outputText;
    expect(() => parse(output, { ecmaVersion: 2019, sourceType: 'script' })).not.toThrow();
    expect(output).not.toMatch(/require\(["']node:/);
  });

  it('control: the gate sees what is forbidden — require("node:fs") and ES2020 (??)', () => {
    expect(() => parse('const a = b ?? c;', { ecmaVersion: 2019, sourceType: 'script' })).toThrow();
    expect('require("node:fs")').toMatch(/require\(["']node:/);
  });
});
