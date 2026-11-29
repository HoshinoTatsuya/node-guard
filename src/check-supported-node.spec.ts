import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { checkSupportedNode } from './check-supported-node';

/**
 * A monorepo: a workspace package usually does not write engines, the
 * root sets it. Each fixture is built so that the answer "found the wrong
 * manifest" differs from the correct one: manifests at different levels have
 * DIFFERENT ranges, and the checked version falls within exactly one of them.
 */
describe('checkSupportedNode: searching for engines.node up the tree', () => {
  let root = '';

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'check-supported-node-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const write = (directory: string, manifest: unknown): string => {
    mkdirSync(directory, { recursive: true });
    const path = join(directory, 'package.json');
    writeFileSync(path, typeof manifest === 'string' ? manifest : JSON.stringify(manifest));
    return path;
  };

  it('a workspace package without engines — the root with engines judges (on both sides of the bound)', () => {
    const service = join(root, 'packages', 'svc');
    write(service, { name: 'svc' });
    const rootManifest = write(root, { name: 'mono', engines: { node: '>=24.0.0' } });

    expect(checkSupportedNode({ from: join(service, 'dist'), version: '24.0.0' })).toEqual({
      ok: true,
      manifestPath: rootManifest,
      range: '>=24.0.0',
    });
    expect(checkSupportedNode({ from: service, version: '23.99.99' })).toEqual({
      ok: false,
      reason: `Node 23.99.99 is not within engines.node ">=24.0.0" (${rootManifest})`,
    });
  });

  it('the nearest manifest with engines wins over the root', () => {
    const service = join(root, 'packages', 'svc');
    const serviceManifest = write(service, { name: 'svc', engines: { node: '>=99.0.0' } });
    write(root, { name: 'mono', engines: { node: '>=24.0.0' } });

    expect(checkSupportedNode({ from: service, version: '24.0.0' })).toEqual({
      ok: false,
      reason: `Node 24.0.0 is not within engines.node ">=99.0.0" (${serviceManifest})`,
    });
  });

  it('engines without node (only npm) is skipped the same way as a manifest without engines', () => {
    const service = join(root, 'packages', 'svc');
    write(service, { name: 'svc', engines: { npm: '>=10' } });
    const rootManifest = write(root, { name: 'mono', engines: { node: '24.x' } });

    expect(checkSupportedNode({ from: service, version: '24.3.0' })).toEqual({
      ok: true,
      manifestPath: rootManifest,
      range: '24.x',
    });
  });

  it.each([
    ['pnpm-workspace.yaml', 'packages:\n  - packages/*\n'],
    ['lerna.json', '{}'],
  ])(
    'a workspace root (%s) without engines — a refusal, the manifest above the root is not read',
    (marker, text) => {
      // Above the repository is a foreign manifest that WOULD let this version through.
      const repository = join(root, 'repo');
      const service = join(repository, 'packages', 'svc');
      const serviceManifest = write(service, { name: 'svc' });
      const repositoryManifest = write(repository, { name: 'mono', private: true });
      writeFileSync(join(repository, marker), text);
      write(root, { name: 'home', engines: { node: '>=24.0.0' } });

      expect(checkSupportedNode({ from: service, version: '24.0.0' })).toEqual({
        ok: false,
        reason: `engines.node is not set in any package.json from ${service} to the workspace root ${repository} (checked: ${serviceManifest}, ${repositoryManifest}) — the supported Node version cannot be determined`,
      });
    },
  );

  it('a workspace root by the workspaces field is a boundary of the climb too', () => {
    const repository = join(root, 'repo');
    const service = join(repository, 'packages', 'svc');
    write(service, { name: 'svc' });
    write(repository, { name: 'mono', workspaces: ['packages/*'] });
    write(root, { name: 'home', engines: { node: '>=24.0.0' } });

    const result = checkSupportedNode({ from: service, version: '24.0.0' });

    expect(result.ok).toBe(false);
    expect(result.ok ? '' : result.reason).toContain(`to the workspace root ${repository}`);
  });

  it.each([
    ['a directory', (path: string) => mkdirSync(path)],
    ['a file (worktree, submodule)', (path: string) => writeFileSync(path, 'gitdir: /elsewhere\n')],
  ])(
    'a repository root (.git is %s) without engines — a refusal, the manifest above is not read',
    (_, makeGit) => {
      const repository = join(root, 'repo');
      const service = join(repository, 'packages', 'svc');
      write(service, { name: 'svc' });
      write(repository, { name: 'mono', private: true });
      makeGit(join(repository, '.git'));
      write(root, { name: 'home', engines: { node: '>=24.0.0' } });

      const result = checkSupportedNode({ from: service, version: '24.0.0' });

      expect(result.ok).toBe(false);
      expect(result.ok ? '' : result.reason).toContain(`to the repository root ${repository}`);
    },
  );

  it('engines at the repository root (.git next to it) — it judges', () => {
    const repository = join(root, 'repo');
    const service = join(repository, 'packages', 'svc');
    write(service, { name: 'svc' });
    const repositoryManifest = write(repository, { name: 'mono', engines: { node: '>=24.0.0' } });
    mkdirSync(join(repository, '.git'));

    expect(checkSupportedNode({ from: service, version: '24.0.0' })).toEqual({
      ok: true,
      manifestPath: repositoryManifest,
      range: '>=24.0.0',
    });
  });

  it('control: without a workspace marker the climb reaches the manifest above', () => {
    // The same layout as above, but without pnpm-workspace.yaml, workspaces and .git: the answer
    // must differ, otherwise the tests above are green on "never climb".
    const repository = join(root, 'repo');
    const service = join(repository, 'packages', 'svc');
    write(service, { name: 'svc' });
    write(repository, { name: 'mono', private: true });
    const upper = write(root, { name: 'home', engines: { node: '>=24.0.0' } });

    expect(checkSupportedNode({ from: service, version: '24.0.0' })).toEqual({
      ok: true,
      manifestPath: upper,
      range: '>=24.0.0',
    });
  });

  it.each([
    ['not JSON', '{', /not JSON/],
    // "engines is not an object", not "engines.node is not set": it is set, but of the wrong shape.
    ['engines as a string', { engines: '>=24.0.0' }, /: engines is not an object \(string\)/],
    ['engines as an array', { engines: ['>=24.0.0'] }, /: engines is not an object \(array\)/],
    ['engines null', { engines: null }, /: engines is not an object \(null\)/],
    [
      'engines.node is not a string',
      { engines: { node: 24 } },
      /engines\.node is not set as a string \(number\)/,
    ],
    ['engines.node null', { engines: { node: null } }, /engines\.node is not set as a string \(null\)/],
    ['the manifest is not an object', '[]', /: the manifest is not an object \(array\)/],
  ])(
    'the nearest manifest of the wrong shape (%s) — a refusal, not "let us look higher"',
    (_, manifest, reason) => {
      const service = join(root, 'packages', 'svc');
      const serviceManifest = write(service, manifest);
      write(root, { name: 'mono', engines: { node: '>=24.0.0' } });

      const result = checkSupportedNode({ from: service, version: '24.0.0' });

      expect(result.ok).toBe(false);
      expect(result.ok ? '' : result.reason).toMatch(reason);
      expect(result.ok ? '' : result.reason).toContain(serviceManifest);
    },
  );

  it('no manifest up to the FS root has engines.node — a refusal with the list of checked ones', () => {
    // A fixture precondition: there is no manifest above the temporary directory.
    const ancestors: string[] = [];
    for (let directory = dirname(root); ; directory = dirname(directory)) {
      if (existsSync(join(directory, 'package.json'))) {
        ancestors.push(directory);
      }
      if (dirname(directory) === directory) {
        break;
      }
    }
    expect(ancestors).toEqual([]);
    const service = join(root, 'packages', 'svc');
    const serviceManifest = write(service, { name: 'svc' });
    const rootManifest = write(root, { name: 'mono' });

    expect(checkSupportedNode({ from: service, version: '24.0.0' })).toEqual({
      ok: false,
      reason: `engines.node is not set in any package.json above ${service} (checked: ${serviceManifest}, ${rootManifest}) — the supported Node version cannot be determined`,
    });
  });

  it('without version — the current process is checked', () => {
    const manifestPath = write(root, { engines: { node: `>=${process.versions.node}` } });

    expect(checkSupportedNode({ from: root })).toEqual({
      ok: true,
      manifestPath,
      range: `>=${process.versions.node}`,
    });
  });

  it('a check without side effects: neither stderr nor process.exit on a refusal', () => {
    const exit = jest.spyOn(process, 'exit').mockImplementation((code) => {
      throw new Error(`exit ${String(code)}`);
    });
    const writeSync = jest.spyOn(require('node:fs') as typeof import('node:fs'), 'writeSync');
    write(root, { engines: { node: '>=99.0.0' } });

    const result = checkSupportedNode({ from: root, version: '24.0.0' });

    expect({ ok: result.ok, exit: exit.mock.calls, write: writeSync.mock.calls }).toEqual({
      ok: false,
      exit: [],
      write: [],
    });
  });
});
