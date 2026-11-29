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
 * External audit No. 2 (17.11.2026): the claims that turned out to be true — each
 * with its own test. Project directories come from mkdtemp and are removed in afterAll.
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

describe('the guard refuses with a reason on a Node without APIs newer than ES2018 (Node 10)', () => {
  it('the sample did not degenerate: the runtime files are found', () => {
    expect(runtimeFiles.length).toBeGreaterThan(8);
  });

  /**
   * The build's `lib: es2018` does NOT catch ES2019–ES2020 APIs: @types/node pulls in
   * `/// <reference lib="es2020" />` (measured: `flatMap` and `Object.fromEntries`
   * compile, `findLast` and `Object.hasOwn` do not). That is why the names of APIs that
   * Node 10 lacks are searched for in the transpilation output by the parse tree.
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
  /** Property and identifier names in the output, except accesses through typeof (a presence check). */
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

  it('the build output does not call APIs newer than Node 10 (except a presence check through typeof)', () => {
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

  it('control of the name gate: flatMap in the output is found, under typeof it is not', () => {
    expect(
      namesIn('[1].flatMap(f); typeof Object.fromEntries;').filter((n) => NEWER_THAN_NODE_10.includes(n)),
    ).toEqual(['flatMap']);
  });

  it('the build output on a Node without flat/flatMap/fromEntries — the "is not within" refusal, not a TypeError', () => {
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
    // APIs that Node 10 lacks: they are deleted before the guard loads.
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
    expect({ ok: result.ok, reason: result.reason?.includes('Node 10.24.1 is not within') }).toEqual({
      ok: false,
      reason: true,
    });
  });
});

describe("the cgroup memory cap: the process's own cgroup, ancestors, v1 hierarchical", () => {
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
      'v2, --cgroupns=host: a root without memory.max, the own cgroup with a cap (a docker measurement)',
      { '/proc/self/cgroup': '0::/docker/abc\n', '/sys/fs/cgroup/docker/abc/memory.max': '268435456\n' },
      268_435_456,
    ],
    [
      'v2, the limit at the pod level, the container has max',
      {
        '/proc/self/cgroup': '0::/kubepods/pod1/c1\n',
        '/sys/fs/cgroup/kubepods/pod1/c1/memory.max': 'max\n',
        '/sys/fs/cgroup/kubepods/pod1/memory.max': '536870912\n',
        '/sys/fs/cgroup/kubepods/memory.max': 'max\n',
      },
      536_870_912,
    ],
    [
      'v2, an ancestor has a cap smaller than its own — the smaller one applies',
      {
        '/proc/self/cgroup': '0::/a/b\n',
        '/sys/fs/cgroup/a/b/memory.max': '1073741824\n',
        '/sys/fs/cgroup/a/memory.max': '536870912\n',
      },
      536_870_912,
    ],
    [
      'v2, --cgroupns=private: the own cgroup is the mount root',
      { '/proc/self/cgroup': '0::/\n', '/sys/fs/cgroup/memory.max': '268435456\n' },
      268_435_456,
    ],
    ['v2, no cap anywhere', { '/proc/self/cgroup': '0::/a\n', '/sys/fs/cgroup/a/memory.max': 'max\n' }, null],
    [
      'v1: hierarchical_memory_limit of the own cgroup (the kernel accounted for the ancestors)',
      {
        '/proc/self/cgroup': '12:memory:/svc/app\n11:cpu,cpuacct:/svc/app\n',
        '/sys/fs/cgroup/memory/svc/app/memory.stat': 'cache 0\nhierarchical_memory_limit 402653184\n',
        '/sys/fs/cgroup/memory/svc/app/memory.limit_in_bytes': '9223372036854771712\n',
      },
      402_653_184,
    ],
    [
      'v1, docker without cgroupns: the own cgroup is mounted as the root',
      {
        '/proc/self/cgroup': '12:memory:/docker/abc\n',
        '/sys/fs/cgroup/memory/memory.stat': 'hierarchical_memory_limit 268435456\n',
      },
      268_435_456,
    ],
    [
      'without /proc/self/cgroup: max in v2 does not stop the search, v1 below — the cap',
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

describe('manifest search: a workspace root without package.json', () => {
  it('pnpm-workspace.yaml in a directory without a manifest is a boundary: engines above it (the home directory) does not judge', () => {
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
      atRoot: !result.ok && result.reason.includes(`workspace root ${root}`),
    }).toEqual({ ok: false, atRoot: true });
  });

  it('only devEngines.runtime — a refusal with a hint that the startup needs engines.node', () => {
    const root = join(workspace, 'dev-engines');
    mkdirSync(root, { recursive: true });
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ devEngines: { runtime: { name: 'node', version: '>=24' } } }),
    );
    writeFileSync(join(root, '.git'), 'gitdir: elsewhere\n');
    const result = checkSupportedNode({ from: root, version: '24.22.1' });
    expect(!result.ok && result.reason.includes('only devEngines.runtime is set')).toBe(true);
  });
});

describe('a prerelease Node build — the reason is about the tag, not "cannot be parsed"', () => {
  it.each(['24.0.0-rc.0', '25.0.0-nightly20251101abcdef', '24.0.0-pre'])('%s', (version) => {
    const reason = unsupportedNodeReason(
      version,
      JSON.stringify({ engines: { node: '>=24' } }),
      'package.json',
    );
    expect({
      prerelease: reason?.includes('is a prerelease or nightly build'),
      unparsed: reason?.includes('cannot be parsed'),
    }).toEqual({
      prerelease: true,
      unparsed: false,
    });
  });
});

describe('OpenSSL: component-wise and with a letter patch', () => {
  const facts = (openssl: string) => ({
    openssl,
    icu: '77.1',
    fullIcu: true,
    platform: 'linux',
    arch: 'x64',
  });

  it.each([
    ['1.1.1w', '1.1.1k', []],
    ['1.1.1k', '1.1.1w', ['OpenSSL 1.1.1k is below the required 1.1.1w']],
    ['1.1.1', '1.1.1a', ['OpenSSL 1.1.1 is below the required 1.1.1a']],
    ['0.9.8zh', '0.9.8z', []],
    ['3.1000.0', '3.999.0', []],
    ['3.0.1000', '3.1.0', ['OpenSSL 3.0.1000 is below the required 3.1.0']],
  ])('the process %s, ≥ %s required → %p', (actual, floor, expected) => {
    expect(nodeEnvironmentReasons({ minOpenssl: floor }, facts(actual))).toEqual(expected);
  });
});

describe('heapWithinCgroup: a V8 heap above the cgroup cap — a refusal', () => {
  const base = { openssl: '3.0.17', icu: '77.1', fullIcu: true, platform: 'linux', arch: 'x64' };
  const MIB = 1024 * 1024;

  it.each([
    [{ heapLimitBytes: 2048 * MIB, cgroupMemoryBytes: 512 * MIB }, 1],
    [{ heapLimitBytes: 256 * MIB, cgroupMemoryBytes: 512 * MIB }, 0],
    [{ heapLimitBytes: 2048 * MIB, cgroupMemoryBytes: null }, 0],
    [{}, 1],
  ])('%p → %p reasons', (memory, count) => {
    expect(nodeEnvironmentReasons({ heapWithinCgroup: true }, { ...base, ...memory })).toHaveLength(count);
  });
});

describe('the preload entry point @hoshinotatsuya/node-guard/preload', () => {
  it("refuses BEFORE the main script loads by its project's engines; on a suitable Node the main script runs", () => {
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
      refused: [refused.status, refused.stdout, refused.stderr.startsWith('APP: startup cancelled')],
      allowed: [allowed.status, allowed.stdout],
    }).toEqual({ refused: [1, '', true], allowed: [0, 'MAIN'] });
    // Did not degenerate: the Node process really was started.
    expect(execFileSync(process.execPath, ['-e', 'process.stdout.write("ok")'], { encoding: 'utf8' })).toBe(
      'ok',
    );
  });
});

describe('small edges', () => {
  it('the range syntax vocabulary is frozen deeply (like NODE_RANGE_OPERATOR)', () => {
    const { NODE_RANGE_SYNTAX } = jest.requireActual<
      typeof import('./constants/node-range-operator.constant')
    >('./constants/node-range-operator.constant');
    expect([Object.isFrozen(NODE_RANGE_SYNTAX), Object.isFrozen(NODE_RANGE_SYNTAX.wildcards)]).toEqual([
      true,
      true,
    ]);
  });

  it('a Node without availableParallelism and with an empty os.cpus() — one core, not zero', () => {
    const os = jest.requireActual<typeof import('os')>('os');
    // Node before 18.14: the function does not exist at all. jest.replaceProperty does not substitute a function — the property by hand.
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
