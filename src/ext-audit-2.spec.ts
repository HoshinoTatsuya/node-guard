import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { parse } from 'acorn';
import * as ts from 'typescript';

import { checkSupportedNode } from './check-supported-node';
import { nodeEnvironmentReasons } from './node-environment-reasons';
import { readCgroupMemoryLimit } from './read-cgroup-memory-limit';
import { unsupportedNodeReason } from './unsupported-node-reason';

/**
 * Внешний аудит №2 (17.11.2026): утверждения, оказавшиеся правдой, — каждое
 * своим тестом. Каталоги проектов — из mkdtemp, снимаются в afterAll.
 */
const SRC = __dirname;
const runtimeFiles = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts') && !file.includes('testing'))
  .sort();
const buildOptions = (): ts.CompilerOptions => {
  const read = ts.readConfigFile(join(SRC, '..', 'tsconfig.build.json'), ts.sys.readFile);
  return ts.parseJsonConfigFileContent(read.config, ts.sys, join(SRC, '..')).options;
};

let workspace = '';
beforeAll(() => {
  workspace = mkdtempSync(join(tmpdir(), 'node-guard-audit2-'));
});
afterAll(() => {
  if (workspace.startsWith(tmpdir())) {
    rmSync(workspace, { recursive: true, force: true });
  }
});

describe('защита отказывает с причиной на Node без API новее ES2018 (Node 10)', () => {
  it('выборка не выродилась: рантайм-файлы найдены', () => {
    expect(runtimeFiles.length).toBeGreaterThan(8);
  });

  /**
   * `lib: es2018` сборки API ES2019–ES2020 НЕ ловит: @types/node подключает
   * `/// <reference lib="es2020" />` (замер: `flatMap` и `Object.fromEntries`
   * компилируются, `findLast` и `Object.hasOwn` — нет). Поэтому имена API, которых
   * нет в Node 10, ищутся в выводе транспиляции по дереву разбора.
   */
  const NEWER_THAN_NODE_10 = [
    'flat',
    'flatMap',
    'fromEntries',
    'matchAll',
    'allSettled',
    'globalThis',
    'queueMicrotask',
    'hasOwn',
    'findLast',
    'findLastIndex',
    'replaceAll',
    'structuredClone',
  ];
  /** Имена свойств и идентификаторов в выводе, кроме обращений через typeof (проверка наличия). */
  const namesIn = (source: string): string[] => {
    const found: string[] = [];
    const visit = (node: unknown, guarded: boolean): void => {
      if (typeof node !== 'object' || node === null) {
        return;
      }
      const current = node as {
        type?: string;
        operator?: string;
        name?: string;
        property?: { name?: string };
      };
      const insideTypeof = guarded || (current.type === 'UnaryExpression' && current.operator === 'typeof');
      if (!insideTypeof && current.type === 'Identifier' && typeof current.name === 'string') {
        found.push(current.name);
      }
      for (const value of Object.values(node)) {
        if (Array.isArray(value)) {
          for (const item of value) {
            visit(item, insideTypeof);
          }
        } else {
          visit(value, insideTypeof);
        }
      }
    };
    visit(parse(source, { ecmaVersion: 2019, sourceType: 'script' }), false);
    return found;
  };

  it('вывод сборки не зовёт API новее Node 10 (кроме проверки наличия через typeof)', () => {
    const offenders = runtimeFiles.flatMap((file) => {
      const output = ts.transpileModule(readFileSync(join(SRC, file), 'utf8'), {
        compilerOptions: { ...buildOptions(), removeComments: true },
        fileName: file,
      }).outputText;
      return namesIn(output)
        .filter((name) => NEWER_THAN_NODE_10.includes(name))
        .map((name) => `${file}: ${name}`);
    });
    expect(offenders).toEqual([]);
  });

  it('контроль гейта имён: flatMap в выводе находится, под typeof — нет', () => {
    expect(
      namesIn('[1].flatMap(f); typeof Object.fromEntries;').filter((n) => NEWER_THAN_NODE_10.includes(n)),
    ).toEqual(['flatMap']);
  });

  it('вывод сборки на Node без flat/flatMap/fromEntries — отказ «не входит», а не TypeError', () => {
    const out = join(workspace, 'old-node-build');
    mkdirSync(out, { recursive: true });
    for (const file of runtimeFiles) {
      const output = ts.transpileModule(readFileSync(join(SRC, file), 'utf8'), {
        compilerOptions: buildOptions(),
        fileName: file,
      }).outputText;
      const target = join(out, file.replace(/\.ts$/, '.js'));
      mkdirSync(join(target, '..'), { recursive: true });
      writeFileSync(target, output);
    }
    const project = join(workspace, 'old-node-project');
    mkdirSync(project, { recursive: true });
    writeFileSync(join(project, 'package.json'), JSON.stringify({ engines: { node: '>=24.0.0' } }));
    writeFileSync(join(project, '.git'), 'gitdir: elsewhere\n');
    // API, которых нет в Node 10: удаляются до загрузки защиты.
    const strip =
      'delete Array.prototype.flat; delete Array.prototype.flatMap; delete Object.fromEntries;' +
      'delete String.prototype.matchAll; delete Promise.allSettled;';
    const run = spawnSync(
      process.execPath,
      [
        '-e',
        `${strip} const r = require(${JSON.stringify(join(out, 'check-supported-node.js'))})` +
          `.checkSupportedNode({ from: ${JSON.stringify(project)}, version: '10.24.1' });` +
          'process.stdout.write(JSON.stringify(r));',
      ],
      { encoding: 'utf8', timeout: 20_000 },
    );
    expect({ status: run.status, stderr: run.stderr }).toEqual({ status: 0, stderr: '' });
    const result = JSON.parse(run.stdout) as { ok: boolean; reason?: string };
    expect({ ok: result.ok, reason: result.reason?.includes('Node 10.24.1 не входит') }).toEqual({
      ok: false,
      reason: true,
    });
  });
});

describe('потолок памяти cgroup: своя cgroup процесса, предки, v1 hierarchical', () => {
  const reader =
    (files: Record<string, string>) =>
    (path: string): string => {
      const text = files[path];
      if (text === undefined) {
        throw Object.assign(new Error(`ENOENT ${path}`), { code: 'ENOENT' });
      }
      return text;
    };

  it.each([
    [
      'v2, --cgroupns=host: корень без memory.max, своя cgroup с потолком (замер docker)',
      { '/proc/self/cgroup': '0::/docker/abc\n', '/sys/fs/cgroup/docker/abc/memory.max': '268435456\n' },
      268_435_456,
    ],
    [
      'v2, лимит на уровне пода, у контейнера max',
      {
        '/proc/self/cgroup': '0::/kubepods/pod1/c1\n',
        '/sys/fs/cgroup/kubepods/pod1/c1/memory.max': 'max\n',
        '/sys/fs/cgroup/kubepods/pod1/memory.max': '536870912\n',
        '/sys/fs/cgroup/kubepods/memory.max': 'max\n',
      },
      536_870_912,
    ],
    [
      'v2, у предка потолок меньше своего — действует меньший',
      {
        '/proc/self/cgroup': '0::/a/b\n',
        '/sys/fs/cgroup/a/b/memory.max': '1073741824\n',
        '/sys/fs/cgroup/a/memory.max': '536870912\n',
      },
      536_870_912,
    ],
    [
      'v2, --cgroupns=private: своя cgroup — корень монтирования',
      { '/proc/self/cgroup': '0::/\n', '/sys/fs/cgroup/memory.max': '268435456\n' },
      268_435_456,
    ],
    [
      'v2, без потолка нигде',
      { '/proc/self/cgroup': '0::/a\n', '/sys/fs/cgroup/a/memory.max': 'max\n' },
      null,
    ],
    [
      'v1: hierarchical_memory_limit своей cgroup (ядро учло предков)',
      {
        '/proc/self/cgroup': '12:memory:/svc/app\n11:cpu,cpuacct:/svc/app\n',
        '/sys/fs/cgroup/memory/svc/app/memory.stat': 'cache 0\nhierarchical_memory_limit 402653184\n',
        '/sys/fs/cgroup/memory/svc/app/memory.limit_in_bytes': '9223372036854771712\n',
      },
      402_653_184,
    ],
    [
      'v1, docker без cgroupns: своя cgroup смонтирована корнем',
      {
        '/proc/self/cgroup': '12:memory:/docker/abc\n',
        '/sys/fs/cgroup/memory/memory.stat': 'hierarchical_memory_limit 268435456\n',
      },
      268_435_456,
    ],
    [
      'без /proc/self/cgroup: max в v2 не обрывает поиск, v1 ниже — потолок',
      {
        '/sys/fs/cgroup/memory.max': 'max\n',
        '/sys/fs/cgroup/memory/memory.limit_in_bytes': '268435456\n',
      },
      268_435_456,
    ],
  ])('%s', (_case, files, expected) => {
    expect(readCgroupMemoryLimit(reader(files))).toBe(expected);
  });
});

describe('поиск манифеста: корень рабочего пространства без package.json', () => {
  it('pnpm-workspace.yaml в каталоге без манифеста — граница: engines выше (домашний каталог) не судит', () => {
    const home = join(workspace, 'home');
    const root = join(home, 'repo');
    const pkg = join(root, 'packages', 'app');
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(home, 'package.json'), JSON.stringify({ engines: { node: '>=0.1.0' } }));
    writeFileSync(join(root, 'pnpm-workspace.yaml'), 'packages: [packages/*]\n');
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: 'app' }));
    const result = checkSupportedNode({ from: pkg, version: '24.22.1' });
    expect({
      ok: result.ok,
      atRoot: !result.ok && result.reason.includes(`рабочего пространства ${root}`),
    }).toEqual({ ok: false, atRoot: true });
  });

  it('только devEngines.runtime — отказ с подсказкой, что для старта нужен engines.node', () => {
    const root = join(workspace, 'dev-engines');
    mkdirSync(root, { recursive: true });
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ devEngines: { runtime: { name: 'node', version: '>=24' } } }),
    );
    writeFileSync(join(root, '.git'), 'gitdir: elsewhere\n');
    const result = checkSupportedNode({ from: root, version: '24.22.1' });
    expect(!result.ok && result.reason.includes('задан только devEngines.runtime')).toBe(true);
  });
});

describe('предрелизная сборка Node — причина про метку, а не «не разобрать»', () => {
  it.each(['24.0.0-rc.0', '25.0.0-nightly20251101abcdef', '24.0.0-pre'])('%s', (version) => {
    const reason = unsupportedNodeReason(
      version,
      JSON.stringify({ engines: { node: '>=24' } }),
      'package.json',
    );
    expect({
      prerelease: reason?.includes('предрелизная или ночная сборка'),
      unparsed: reason?.includes('не разобрать'),
    }).toEqual({
      prerelease: true,
      unparsed: false,
    });
  });
});

describe('OpenSSL: покомпонентно и с буквенным патчем', () => {
  const facts = (openssl: string) => ({
    openssl,
    icu: '77.1',
    fullIcu: true,
    platform: 'linux',
    arch: 'x64',
  });

  it.each([
    ['1.1.1w', '1.1.1k', []],
    ['1.1.1k', '1.1.1w', ['OpenSSL 1.1.1k ниже требуемого 1.1.1w']],
    ['1.1.1', '1.1.1a', ['OpenSSL 1.1.1 ниже требуемого 1.1.1a']],
    ['0.9.8zh', '0.9.8z', []],
    ['3.1000.0', '3.999.0', []],
    ['3.0.1000', '3.1.0', ['OpenSSL 3.0.1000 ниже требуемого 3.1.0']],
  ])('процесс %s, требуется ≥ %s → %p', (actual, floor, expected) => {
    expect(nodeEnvironmentReasons({ minOpenssl: floor }, facts(actual))).toEqual(expected);
  });
});

describe('heapWithinCgroup: куча V8 больше потолка cgroup — отказ', () => {
  const base = { openssl: '3.0.17', icu: '77.1', fullIcu: true, platform: 'linux', arch: 'x64' };
  const MIB = 1024 * 1024;

  it.each([
    [{ heapLimitBytes: 2048 * MIB, cgroupMemoryBytes: 512 * MIB }, 1],
    [{ heapLimitBytes: 256 * MIB, cgroupMemoryBytes: 512 * MIB }, 0],
    [{ heapLimitBytes: 2048 * MIB, cgroupMemoryBytes: null }, 0],
    [{}, 1],
  ])('%p → причин %p', (memory, count) => {
    expect(nodeEnvironmentReasons({ heapWithinCgroup: true }, { ...base, ...memory })).toHaveLength(count);
  });
});

describe('вход предзагрузки @hoshinotatsuya/node-guard/preload', () => {
  it('отказывает ДО загрузки главного скрипта по engines его проекта; подходящий Node — главный выполняется', () => {
    const project = join(workspace, 'preload-project');
    mkdirSync(join(project, 'dist'), { recursive: true });
    writeFileSync(join(project, '.git'), 'gitdir: elsewhere\n');
    writeFileSync(join(project, 'dist', 'main.js'), "process.stdout.write('MAIN');\n");
    const preload = join(workspace, 'preload-build');
    mkdirSync(preload, { recursive: true });
    for (const file of runtimeFiles) {
      const target = join(preload, file.replace(/\.ts$/, '.js'));
      mkdirSync(join(target, '..'), { recursive: true });
      writeFileSync(
        target,
        ts.transpileModule(readFileSync(join(SRC, file), 'utf8'), {
          compilerOptions: buildOptions(),
          fileName: file,
        }).outputText,
      );
    }
    const run = (range: string) => {
      writeFileSync(join(project, 'package.json'), JSON.stringify({ engines: { node: range } }));
      return spawnSync(
        process.execPath,
        ['--require', join(preload, 'preload.js'), join(project, 'dist', 'main.js')],
        {
          encoding: 'utf8',
          timeout: 20_000,
          env: { ...process.env, NODE_GUARD_LABEL: 'APP' },
        },
      );
    };
    const refused = run('<1.0.0');
    const allowed = run(`>=${process.versions.node}`);
    expect({
      refused: [refused.status, refused.stdout, refused.stderr.startsWith('APP: запуск отменён')],
      allowed: [allowed.status, allowed.stdout],
    }).toEqual({ refused: [1, '', true], allowed: [0, 'MAIN'] });
    // Не выродилось: процесс Node действительно запускался.
    expect(execFileSync(process.execPath, ['-e', 'process.stdout.write("ok")'], { encoding: 'utf8' })).toBe(
      'ok',
    );
  });
});

describe('мелкие края', () => {
  it('словарь синтаксиса диапазона заморожен глубоко (как NODE_RANGE_OPERATOR)', () => {
    const { NODE_RANGE_SYNTAX } = jest.requireActual<
      typeof import('./constants/node-range-operator.constant')
    >('./constants/node-range-operator.constant');
    expect([Object.isFrozen(NODE_RANGE_SYNTAX), Object.isFrozen(NODE_RANGE_SYNTAX.wildcards)]).toEqual([
      true,
      true,
    ]);
  });

  it('Node без availableParallelism и с пустым os.cpus() — одно ядро, а не ноль', () => {
    const os = jest.requireActual<typeof import('os')>('os');
    // Node до 18.14: функции нет вовсе. jest.replaceProperty функцию не подменяет — свойство вручную.
    const saved = Object.getOwnPropertyDescriptor(os, 'availableParallelism');
    Object.defineProperty(os, 'availableParallelism', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    jest.spyOn(os, 'cpus').mockReturnValue([]);
    try {
      const { readNodeEnvironment } =
        jest.requireActual<typeof import('./read-node-environment')>('./read-node-environment');
      expect(readNodeEnvironment().cpus).toBe(1);
    } finally {
      if (saved !== undefined) {
        Object.defineProperty(os, 'availableParallelism', saved);
      }
    }
  });
});
