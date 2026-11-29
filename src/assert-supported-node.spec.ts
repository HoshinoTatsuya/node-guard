import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { assertSupportedNode } from './assert-supported-node';
import { unsupportedNodeReason } from './unsupported-node-reason';

/**
 * The service label in the refusal line is the `label` parameter.
 */
describe('assertSupportedNode: a startup refusal — a line to stderr and exit code 1', () => {
  let root = '';
  let exit: jest.SpyInstance;
  let write: jest.SpyInstance;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'assert-supported-node-'));
    exit = jest.spyOn(process, 'exit').mockImplementation((code) => {
      throw new Error(`exit ${String(code)}`);
    });
    // The refusal is written synchronously to fd 2 (fs.writeSync), not through
    // process.stderr: into a pipe that one writes asynchronously, and exit would cut the write off.
    write = jest
      .spyOn(require('node:fs') as typeof import('node:fs'), 'writeSync')
      .mockImplementation(() => 0);
  });

  afterEach(() => {
    exit.mockRestore();
    write.mockRestore();
    rmSync(root, { recursive: true, force: true });
  });

  const manifest = (directory: string, engines: string): void => {
    writeFileSync(join(directory, 'package.json'), JSON.stringify({ engines: { node: engines } }));
  };

  it('a manifest higher up the tree, the current Node within engines — no refusal', () => {
    // As in a build: dist/src/common/runtime → the root package.json.
    const nested = join(root, 'dist', 'src', 'common', 'runtime');
    mkdirSync(nested, { recursive: true });
    manifest(root, `>=${process.versions.node}`);

    assertSupportedNode({ from: nested, label: 'APP' });

    expect({ exit: exit.mock.calls, write: write.mock.calls }).toEqual({
      exit: [],
      write: [],
    });
  });

  it('a monorepo: a package without engines — the root judges, no refusal (the check is checkSupportedNode)', () => {
    const service = join(root, 'packages', 'svc');
    mkdirSync(service, { recursive: true });
    writeFileSync(join(service, 'package.json'), JSON.stringify({ name: 'svc' }));
    manifest(root, `>=${process.versions.node}`);

    assertSupportedNode({ from: service, label: 'APP' });

    expect({ exit: exit.mock.calls, write: write.mock.calls }).toEqual({ exit: [], write: [] });
  });

  it("the current Node outside the nearest manifest's engines — a reason and exit code 1", () => {
    const nested = join(root, 'dist', 'src');
    mkdirSync(nested, { recursive: true });
    manifest(root, '>=99.0.0');
    // The nearest one is the root; a manifest above it (if any) is not read.

    expect(() => assertSupportedNode({ from: nested, label: 'APP' })).toThrow('exit 1');
    expect(write.mock.calls).toEqual([
      [
        2,
        `APP: startup cancelled — Node ${process.versions.node} is not within engines.node ">=99.0.0" (${join(root, 'package.json')})\n`,
      ],
    ]);
  });

  it('a relative from — the search goes from the absolute path and climbs above the working directory', () => {
    const nested = join(root, 'dist', 'src');
    mkdirSync(nested, { recursive: true });
    manifest(root, `>=${process.versions.node}`);
    const cwd = process.cwd();
    process.chdir(nested);
    try {
      assertSupportedNode({ from: '.', label: 'APP' });
    } finally {
      process.chdir(cwd);
    }

    expect({ exit: exit.mock.calls, write: write.mock.calls }).toEqual({ exit: [], write: [] });
  });

  it.each(['EAGAIN', 'EPIPE'])(
    'the refusal write threw %s (a non-blocking stderr, a closed pipe) — exit code 1 anyway',
    (code) => {
      manifest(root, '>=999.0.0');
      write.mockImplementation(() => {
        throw Object.assign(new Error(`write ${code}`), { code });
      });

      const thrown = (() => {
        try {
          assertSupportedNode({ from: root, label: 'APP' });
          return 'no exception';
        } catch (error) {
          return (error as Error).message;
        }
      })();

      // The startup refusal is more important than the line about it: without exit code 1 the process would go on
      // on an unsupported Node (or would fail with someone else's write exception).
      expect({ thrown, exit: exit.mock.calls, writes: write.mock.calls.length }).toEqual({
        thrown: 'exit 1',
        exit: [[1]],
        writes: 1,
      });
    },
  );

  it('no manifest in any directory above — a refusal, not a pass', () => {
    // A fixture precondition: there is no manifest above the temporary directory. If there
    // is one, the test fails here with a named reason instead of checking the wrong thing.
    const ancestors: string[] = [];
    for (let directory = root; ; directory = dirname(directory)) {
      if (existsSync(join(directory, 'package.json'))) {
        ancestors.push(directory);
      }
      if (dirname(directory) === directory) {
        break;
      }
    }
    expect(ancestors).toEqual([]);

    expect(() => assertSupportedNode({ from: root, label: 'APP' })).toThrow('exit 1');
    expect(write.mock.calls).toEqual([
      [
        2,
        `APP: startup cancelled — package.json was not found in any directory above ${root} — the supported Node version cannot be determined\n`,
      ],
    ]);
  });
});

describe('unsupportedNodeReason: a startup refusal on a Node outside engines.node', () => {
  const manifest = (engines: unknown): string => JSON.stringify({ name: 'x', engines });

  it('a version within the range — no reason; below the bound — a reason with the version and the range', () => {
    // A control both ways: the same bound lets 24.0.0 and 24.21.0 through
    // (the image) and does not let 22.12.0 and 23.99.99 through.
    const text = manifest({ node: '>=24.0.0' });

    expect(unsupportedNodeReason('24.0.0', text, 'package.json')).toBeNull();
    expect(unsupportedNodeReason('24.21.0', text, 'package.json')).toBeNull();
    expect(unsupportedNodeReason('22.12.0', text, 'package.json')).toBe(
      'Node 22.12.0 is not within engines.node ">=24.0.0" (package.json)',
    );
    expect(unsupportedNodeReason('23.99.99', text, 'package.json')).toBe(
      'Node 23.99.99 is not within engines.node ">=24.0.0" (package.json)',
    );
  });

  it('"could not determine" is a refusal, not a pass', () => {
    expect(unsupportedNodeReason('24.11.0', '{', 'p')).toMatch(/^p: not JSON/);
    expect(unsupportedNodeReason('24.11.0', 'null', 'p')).toMatch(
      /^p: the manifest is not an object \(null\)/,
    );
    expect(unsupportedNodeReason('24.11.0', manifest(undefined), 'p')).toMatch(/engines\.node is not set/);
    expect(unsupportedNodeReason('24.11.0', manifest({ node: 24 }), 'p')).toMatch(/engines\.node is not set/);
    expect(unsupportedNodeReason('24.11.0', '"x"', 'p')).toMatch(
      /^p: the manifest is not an object \(string\)/,
    );
    // engines is set, but not as an object — its own reason, not "engines.node is not set".
    for (const [engines, kind] of [
      ['>=24.0.0', 'string'],
      [['>=24.0.0'], 'array'],
      [24, 'number'],
      [null, 'null'],
    ] as const) {
      const reason = unsupportedNodeReason('24.11.0', manifest(engines), 'p') ?? '';
      expect(reason).toMatch(new RegExp(`^p: engines is not an object \\(${kind}\\)`));
      expect(reason).not.toContain('engines.node is not set');
    }
    // Control: an engines object without node — still "engines.node is not set".
    expect(unsupportedNodeReason('24.11.0', manifest({ npm: '>=10' }), 'p')).toMatch(
      /^p: engines\.node is not set —/,
    );
    // `>=24` is a legitimate partial notation since 0.2.0; an unparsable one is `latest`.
    expect(unsupportedNodeReason('24.11.0', manifest({ node: 'latest' }), 'p')).toMatch(/cannot be parsed/);
    expect(unsupportedNodeReason('24.11.0', manifest({ node: '>=24' }), 'p')).toBeNull();
    // A prerelease node build: it is not within a range without a tag — a refusal with a reason about the tag (0.4.0).
    expect(unsupportedNodeReason('25.0.0-pre', manifest({ node: '>=24.0.0' }), 'p')).toMatch(
      /is a prerelease or nightly build/,
    );
  });
});
