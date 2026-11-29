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

describe('nodeEnvironmentReasons: the environment beyond the version', () => {
  it('all requirements are met — no reasons', () => {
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
    ['3.0.18', ['OpenSSL 3.0.17+quic is below the required 3.0.18']],
    ['3.1', ['OpenSSL 3.0.17+quic is below the required 3.1']],
    ['2.9.99', []],
  ])('the OpenSSL floor %s against 3.0.17+quic', (minOpenssl, expected) => {
    expect(nodeEnvironmentReasons({ minOpenssl }, LINUX)).toEqual(expected);
  });

  it('OpenSSL cannot be determined (a build without crypto) — a refusal, not a pass', () => {
    expect(nodeEnvironmentReasons({ minOpenssl: '3.0' }, { ...LINUX, openssl: undefined })).toEqual([
      'the OpenSSL version cannot be determined ("undefined"), ≥ 3.0 is required',
    ]);
  });

  it('full ICU: small-icu and a build without Intl are different reasons', () => {
    expect([
      nodeEnvironmentReasons({ fullIcu: true }, { ...LINUX, fullIcu: false }),
      nodeEnvironmentReasons({ fullIcu: true }, { ...LINUX, fullIcu: false, icu: undefined }),
      nodeEnvironmentReasons({ fullIcu: false }, { ...LINUX, fullIcu: false }),
    ]).toEqual([
      ['ICU 77.1 without full data (small-icu): locales other than English are unavailable'],
      ['Node is built without ICU (Intl), full ICU is required'],
      [],
    ]);
  });

  it('a platform and an architecture outside the list — a reason for each', () => {
    expect(nodeEnvironmentReasons({ platforms: ['darwin'], arches: ['arm64'] }, LINUX)).toEqual([
      'platform linux is not among the allowed ones (darwin)',
      'architecture x64 is not among the allowed ones (arm64)',
    ]);
  });

  it('a typo in the requirements is an exception: an empty list, OpenSSL not X.Y[.Z]', () => {
    expect(() => nodeEnvironmentReasons({ platforms: [] }, LINUX)).toThrow('platforms');
    expect(() => nodeEnvironmentReasons({ arches: [] }, LINUX)).toThrow('arches');
    expect(() => nodeEnvironmentReasons({ minOpenssl: '3' }, LINUX)).toThrow('minOpenssl');
    expect(() => nodeEnvironmentReasons({ minOpenssl: '>=3.0' }, LINUX)).toThrow('minOpenssl');
  });
});

describe('checkSupportedNode / assertSupportedNode with environment requirements', () => {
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

  it('the version fits, the environment does not: a refusal with the environment reasons', () => {
    const result = checkSupportedNode({
      from: root,
      environment: { arches: ['arm64'], minOpenssl: '9.0' },
      facts: LINUX,
    });
    expect(result).toEqual({
      ok: false,
      reason:
        'the environment does not fit: OpenSSL 3.0.17+quic is below the required 9.0; architecture x64 is not among the allowed ones (arm64)',
    });
  });

  it('without requirements — the previous behaviour; with met ones — ok', () => {
    expect(checkSupportedNode({ from: root }).ok).toBe(true);
    expect(checkSupportedNode({ from: root, environment: { platforms: ['linux'] }, facts: LINUX }).ok).toBe(
      true,
    );
  });

  it('assertSupportedNode: the process architecture outside the list — a line to stderr and exit code 1', () => {
    const exit = jest.spyOn(process, 'exit').mockImplementation((code) => {
      throw new Error(`exit ${String(code)}`);
    });
    const write = jest
      .spyOn(require('node:fs') as typeof import('node:fs'), 'writeSync')
      .mockImplementation(() => 0);
    try {
      expect(() =>
        assertSupportedNode({ from: root, label: 'APP', environment: { arches: ['no-such-arch'] } }),
      ).toThrow('exit 1');
      expect(String(write.mock.calls[0]?.[1])).toBe(
        `APP: startup cancelled — the environment does not fit: architecture ${process.arch} is not among the allowed ones (no-such-arch)\n`,
      );
    } finally {
      exit.mockRestore();
      write.mockRestore();
    }
  });
});

describe('the current process environment and the one-line report', () => {
  it('readNodeEnvironment — the process versions, the heap, the cores', () => {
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

  it('an official Node build — full ICU (a Russian month name is not in English)', () => {
    expect(detectFullIcu()).toBe(true);
  });

  it('small-icu (the month in English) and a build without Intl — not full', () => {
    const saved = globalThis.Intl;
    const replaceIntl = (value: unknown): void => {
      Object.defineProperty(globalThis, 'Intl', { value, configurable: true, writable: true });
    };
    try {
      // small-icu: formatting works, but knows only English.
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

  it('the report: everything in one line, in a fixed order', () => {
    expect(nodeEnvironmentReport(LINUX)).toBe(
      'node 24.22.1 (v8 13.6.233.10, openssl 3.0.17+quic, icu 77.1 full) linux/x64, V8 heap 2095 MiB, cgroup 512 MiB, cpus 2',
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
      'node 24.22.1 (v8 13.6.233.10, openssl none, icu none) linux/x64, V8 heap 2095 MiB, cgroup unlimited, cpus 2',
    );
    expect(nodeEnvironmentReport()).not.toContain('\n');
  });

  it.each([
    [{ '/sys/fs/cgroup/memory.max': '536870912\n' }, 536_870_912],
    [{ '/sys/fs/cgroup/memory.max': 'max\n' }, null],
    [{ '/sys/fs/cgroup/memory/memory.limit_in_bytes': '268435456' }, 268_435_456],
    [{ '/sys/fs/cgroup/memory/memory.limit_in_bytes': '9223372036854771712' }, null],
    [{}, null],
  ])('the cgroup cap: %p → %p', (files, expected) => {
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
