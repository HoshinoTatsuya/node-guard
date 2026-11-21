import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { assertSupportedNode } from './assert-supported-node';
import { checkSupportedNode } from './check-supported-node';
import { detectFullIcu } from './detect-full-icu';
import { nodeEnvironmentReasons } from './node-environment-reasons';
import { nodeEnvironmentReport } from './node-environment-report';
import { readCgroupMemoryLimit } from './read-cgroup-memory-limit';
import { readNodeEnvironment } from './read-node-environment';
import type { NodeEnvironment } from './types/node-environment.type';

const LINUX: NodeEnvironment = {
  node: '24.22.1',
  v8: '13.6.233.10',
  openssl: '3.0.17+quic',
  icu: '77.1',
  fullIcu: true,
  platform: 'linux',
  arch: 'x64',
  heapLimitBytes: 2_196_766_720,
  cgroupMemoryBytes: 536_870_912,
  cpus: 2,
};

describe('nodeEnvironmentReasons: среда шире версии', () => {
  it('все требования выполнены — причин нет', () => {
    expect(
      nodeEnvironmentReasons(
        { minOpenssl: '3.0.17', fullIcu: true, platforms: ['linux', 'darwin'], arches: ['x64', 'arm64'] },
        LINUX,
      ),
    ).toEqual([]);
  });

  it.each([
    ['3.0', []],
    ['3.0.17', []],
    ['3.0.18', ['OpenSSL 3.0.17+quic ниже требуемого 3.0.18']],
    ['3.1', ['OpenSSL 3.0.17+quic ниже требуемого 3.1']],
    ['2.9.99', []],
  ])('пол OpenSSL %s против 3.0.17+quic', (minOpenssl, expected) => {
    expect(nodeEnvironmentReasons({ minOpenssl }, LINUX)).toEqual(expected);
  });

  it('OpenSSL не определить (сборка без crypto) — отказ, а не пропуск', () => {
    expect(nodeEnvironmentReasons({ minOpenssl: '3.0' }, { ...LINUX, openssl: undefined })).toEqual([
      'версию OpenSSL не определить («undefined»), требуется ≥ 3.0',
    ]);
  });

  it('полный ICU: small-icu и сборка без Intl — разные причины', () => {
    expect([
      nodeEnvironmentReasons({ fullIcu: true }, { ...LINUX, fullIcu: false }),
      nodeEnvironmentReasons({ fullIcu: true }, { ...LINUX, fullIcu: false, icu: undefined }),
      nodeEnvironmentReasons({ fullIcu: false }, { ...LINUX, fullIcu: false }),
    ]).toEqual([
      ['ICU 77.1 без полных данных (small-icu): локали, кроме английской, недоступны'],
      ['Node собран без ICU (Intl), требуется полный ICU'],
      [],
    ]);
  });

  it('платформа и архитектура вне списка — по причине на каждую', () => {
    expect(nodeEnvironmentReasons({ platforms: ['darwin'], arches: ['arm64'] }, LINUX)).toEqual([
      'платформа linux вне разрешённых (darwin)',
      'архитектура x64 вне разрешённых (arm64)',
    ]);
  });

  it('опечатка в требованиях — исключение: пустой список, OpenSSL не X.Y[.Z]', () => {
    expect(() => nodeEnvironmentReasons({ platforms: [] }, LINUX)).toThrow('platforms');
    expect(() => nodeEnvironmentReasons({ arches: [] }, LINUX)).toThrow('arches');
    expect(() => nodeEnvironmentReasons({ minOpenssl: '3' }, LINUX)).toThrow('minOpenssl');
    expect(() => nodeEnvironmentReasons({ minOpenssl: '>=3.0' }, LINUX)).toThrow('minOpenssl');
  });
});

describe('checkSupportedNode / assertSupportedNode с требованиями к среде', () => {
  let root = '';

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'node-environment-'));
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ engines: { node: `>=${process.versions.node}` } }),
    );
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('версия подходит, среда — нет: отказ с причинами среды', () => {
    const result = checkSupportedNode({
      from: root,
      environment: { arches: ['arm64'], minOpenssl: '9.0' },
      facts: LINUX,
    });
    expect(result).toEqual({
      ok: false,
      reason:
        'среда не подходит: OpenSSL 3.0.17+quic ниже требуемого 9.0; архитектура x64 вне разрешённых (arm64)',
    });
  });

  it('без требований — прежнее поведение; с выполненными — ok', () => {
    expect(checkSupportedNode({ from: root }).ok).toBe(true);
    expect(checkSupportedNode({ from: root, environment: { platforms: ['linux'] }, facts: LINUX }).ok).toBe(
      true,
    );
  });

  it('assertSupportedNode: архитектура процесса вне списка — строка в stderr и код 1', () => {
    const exit = jest.spyOn(process, 'exit').mockImplementation((code) => {
      throw new Error(`exit ${String(code)}`);
    });
    const write = jest
      .spyOn(require('node:fs') as typeof import('node:fs'), 'writeSync')
      .mockImplementation(() => 0);
    try {
      expect(() =>
        assertSupportedNode({ from: root, label: 'APP', environment: { arches: ['нет-такой'] } }),
      ).toThrow('exit 1');
      expect(String(write.mock.calls[0]?.[1])).toBe(
        `APP: запуск отменён — среда не подходит: архитектура ${process.arch} вне разрешённых (нет-такой)\n`,
      );
    } finally {
      exit.mockRestore();
      write.mockRestore();
    }
  });
});

describe('среда текущего процесса и отчёт одной строкой', () => {
  it('readNodeEnvironment — версии процесса, куча, ядра', () => {
    const environment = readNodeEnvironment();
    expect({
      node: environment.node,
      platform: environment.platform,
      arch: environment.arch,
      heap: environment.heapLimitBytes > 0,
      cpus: environment.cpus >= 1,
    }).toEqual({
      node: process.versions.node,
      platform: process.platform,
      arch: process.arch,
      heap: true,
      cpus: true,
    });
  });

  it('официальная сборка Node — полный ICU (русский месяц не по-английски)', () => {
    expect(detectFullIcu()).toBe(true);
  });

  it('small-icu (месяц по-английски) и сборка без Intl — не полный', () => {
    const saved = globalThis.Intl;
    const replaceIntl = (value: unknown): void => {
      Object.defineProperty(globalThis, 'Intl', { value, configurable: true, writable: true });
    };
    try {
      // small-icu: форматирование работает, но знает только английский.
      replaceIntl({
        DateTimeFormat: class {
          format = (): string => 'January';
        },
      });
      const englishOnly = detectFullIcu();
      replaceIntl(undefined);
      const withoutIntl = detectFullIcu();
      replaceIntl(saved);
      expect({ englishOnly, withoutIntl, restored: detectFullIcu() }).toEqual({
        englishOnly: false,
        withoutIntl: false,
        restored: true,
      });
    } finally {
      replaceIntl(saved);
    }
  });

  it('отчёт: всё в одной строке, в фиксированном порядке', () => {
    expect(nodeEnvironmentReport(LINUX)).toBe(
      'node 24.22.1 (v8 13.6.233.10, openssl 3.0.17+quic, icu 77.1 полный) linux/x64, куча V8 2095 МиБ, cgroup 512 МиБ, ядер 2',
    );
    expect(
      nodeEnvironmentReport({
        ...LINUX,
        openssl: undefined,
        icu: undefined,
        fullIcu: false,
        cgroupMemoryBytes: null,
      }),
    ).toBe(
      'node 24.22.1 (v8 13.6.233.10, openssl нет, icu нет) linux/x64, куча V8 2095 МиБ, cgroup без потолка, ядер 2',
    );
    expect(nodeEnvironmentReport()).not.toContain('\n');
  });

  it.each([
    [{ '/sys/fs/cgroup/memory.max': '536870912\n' }, 536_870_912],
    [{ '/sys/fs/cgroup/memory.max': 'max\n' }, null],
    [{ '/sys/fs/cgroup/memory/memory.limit_in_bytes': '268435456' }, 268_435_456],
    [{ '/sys/fs/cgroup/memory/memory.limit_in_bytes': '9223372036854771712' }, null],
    [{}, null],
  ])('потолок cgroup: %p → %p', (files, expected) => {
    const read = (path: string): string => {
      const text = (files as Record<string, string>)[path];
      if (text === undefined) {
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      }
      return text;
    };
    expect(readCgroupMemoryLimit(read)).toBe(expected);
  });
});
