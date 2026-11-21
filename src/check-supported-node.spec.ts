import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { checkSupportedNode } from './check-supported-node';

/**
 * Монорепозиторий: пакет рабочего пространства engines обычно не пишет, его
 * задаёт корень. Каждая фикстура строится так, чтобы ответ «нашёл не тот
 * манифест» отличался от правильного: у манифестов на разных уровнях —
 * РАЗНЫЕ диапазоны, и версия проверки входит ровно в один из них.
 */
describe('checkSupportedNode: поиск engines.node вверх по дереву', () => {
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

  it('пакет рабочего пространства без engines — судит корень с engines (в обе стороны границы)', () => {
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
      reason: `Node 23.99.99 не входит в engines.node «>=24.0.0» (${rootManifest})`,
    });
  });

  it('ближайший манифест с engines выигрывает у корня', () => {
    const service = join(root, 'packages', 'svc');
    const serviceManifest = write(service, { name: 'svc', engines: { node: '>=99.0.0' } });
    write(root, { name: 'mono', engines: { node: '>=24.0.0' } });

    expect(checkSupportedNode({ from: service, version: '24.0.0' })).toEqual({
      ok: false,
      reason: `Node 24.0.0 не входит в engines.node «>=99.0.0» (${serviceManifest})`,
    });
  });

  it('engines без node (только npm) — пропускается так же, как манифест без engines', () => {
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
    'корень рабочего пространства (%s) без engines — отказ, манифест выше корня не читается',
    (marker, text) => {
      // Выше репозитория — чужой манифест, который ПУСТИЛ бы эту версию.
      const repository = join(root, 'repo');
      const service = join(repository, 'packages', 'svc');
      const serviceManifest = write(service, { name: 'svc' });
      const repositoryManifest = write(repository, { name: 'mono', private: true });
      writeFileSync(join(repository, marker), text);
      write(root, { name: 'home', engines: { node: '>=24.0.0' } });

      expect(checkSupportedNode({ from: service, version: '24.0.0' })).toEqual({
        ok: false,
        reason: `engines.node не задан ни в одном package.json от ${service} до корня рабочего пространства ${repository} (проверены: ${serviceManifest}, ${repositoryManifest}) — поддерживаемую версию Node не определить`,
      });
    },
  );

  it('корень рабочего пространства по полю workspaces — тоже граница подъёма', () => {
    const repository = join(root, 'repo');
    const service = join(repository, 'packages', 'svc');
    write(service, { name: 'svc' });
    write(repository, { name: 'mono', workspaces: ['packages/*'] });
    write(root, { name: 'home', engines: { node: '>=24.0.0' } });

    const result = checkSupportedNode({ from: service, version: '24.0.0' });

    expect(result.ok).toBe(false);
    expect(result.ok ? '' : result.reason).toContain(`до корня рабочего пространства ${repository}`);
  });

  it.each([
    ['каталог', (path: string) => mkdirSync(path)],
    ['файл (worktree, подмодуль)', (path: string) => writeFileSync(path, 'gitdir: /elsewhere\n')],
  ])('корень репозитория (.git — %s) без engines — отказ, манифест выше не читается', (_, makeGit) => {
    const repository = join(root, 'repo');
    const service = join(repository, 'packages', 'svc');
    write(service, { name: 'svc' });
    write(repository, { name: 'mono', private: true });
    makeGit(join(repository, '.git'));
    write(root, { name: 'home', engines: { node: '>=24.0.0' } });

    const result = checkSupportedNode({ from: service, version: '24.0.0' });

    expect(result.ok).toBe(false);
    expect(result.ok ? '' : result.reason).toContain(`до корня репозитория ${repository}`);
  });

  it('engines в корне репозитория (.git рядом) — судит он', () => {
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

  it('контроль: без признака рабочего пространства подъём доходит до манифеста выше', () => {
    // Та же раскладка, что выше, но без pnpm-workspace.yaml, workspaces и .git: ответ
    // обязан отличаться, иначе тесты выше зелены на «никогда не подниматься».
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
    ['не JSON', '{', /не JSON/],
    // «engines не объект», а не «engines.node не задан»: он задан, но не той формы.
    ['engines строкой', { engines: '>=24.0.0' }, /: engines не объект \(string\)/],
    ['engines массивом', { engines: ['>=24.0.0'] }, /: engines не объект \(массив\)/],
    ['engines null', { engines: null }, /: engines не объект \(null\)/],
    ['engines.node не строка', { engines: { node: 24 } }, /engines\.node не задан строкой \(number\)/],
    ['engines.node null', { engines: { node: null } }, /engines\.node не задан строкой \(null\)/],
    ['манифест не объект', '[]', /: манифест не объект \(массив\)/],
  ])('ближайший манифест неверной формы (%s) — отказ, а не «поищем выше»', (_, manifest, reason) => {
    const service = join(root, 'packages', 'svc');
    const serviceManifest = write(service, manifest);
    write(root, { name: 'mono', engines: { node: '>=24.0.0' } });

    const result = checkSupportedNode({ from: service, version: '24.0.0' });

    expect(result.ok).toBe(false);
    expect(result.ok ? '' : result.reason).toMatch(reason);
    expect(result.ok ? '' : result.reason).toContain(serviceManifest);
  });

  it('ни в одном манифесте до корня ФС нет engines.node — отказ со списком проверенных', () => {
    // Предусловие фикстуры: выше временного каталога манифеста нет.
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
      reason: `engines.node не задан ни в одном package.json выше ${service} (проверены: ${serviceManifest}, ${rootManifest}) — поддерживаемую версию Node не определить`,
    });
  });

  it('без version — проверяется текущий процесс', () => {
    const manifestPath = write(root, { engines: { node: `>=${process.versions.node}` } });

    expect(checkSupportedNode({ from: root })).toEqual({
      ok: true,
      manifestPath,
      range: `>=${process.versions.node}`,
    });
  });

  it('проверка без побочных эффектов: ни stderr, ни process.exit на отказе', () => {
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
