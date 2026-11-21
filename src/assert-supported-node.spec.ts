import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { assertSupportedNode } from './assert-supported-node';
import { unsupportedNodeReason } from './unsupported-node-reason';

/**
 * Метка сервиса в строке отказа — параметр `label`.
 */
describe('assertSupportedNode: отказ старта — строка в stderr и код 1', () => {
  let root = '';
  let exit: jest.SpyInstance;
  let write: jest.SpyInstance;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'assert-supported-node-'));
    exit = jest.spyOn(process, 'exit').mockImplementation((code) => {
      throw new Error(`exit ${String(code)}`);
    });
    // Отказ пишется синхронно в дескриптор 2 (fs.writeSync), а не через
    // process.stderr: в пайп тот пишет асинхронно, и exit обрывал бы запись.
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

  it('манифест выше по дереву, текущий Node в engines — отказа нет', () => {
    // Как в сборке: dist/src/common/runtime → package.json корня.
    const nested = join(root, 'dist', 'src', 'common', 'runtime');
    mkdirSync(nested, { recursive: true });
    manifest(root, `>=${process.versions.node}`);

    assertSupportedNode({ from: nested, label: 'APP' });

    expect({ exit: exit.mock.calls, write: write.mock.calls }).toEqual({
      exit: [],
      write: [],
    });
  });

  it('монорепозиторий: пакет без engines — судит корень, отказа нет (проверка — checkSupportedNode)', () => {
    const service = join(root, 'packages', 'svc');
    mkdirSync(service, { recursive: true });
    writeFileSync(join(service, 'package.json'), JSON.stringify({ name: 'svc' }));
    manifest(root, `>=${process.versions.node}`);

    assertSupportedNode({ from: service, label: 'APP' });

    expect({ exit: exit.mock.calls, write: write.mock.calls }).toEqual({ exit: [], write: [] });
  });

  it('текущий Node вне engines ближайшего манифеста — причина и код 1', () => {
    const nested = join(root, 'dist', 'src');
    mkdirSync(nested, { recursive: true });
    manifest(root, '>=99.0.0');
    // Ближайший — корень; манифест выше него (если он есть) не читается.

    expect(() => assertSupportedNode({ from: nested, label: 'APP' })).toThrow('exit 1');
    expect(write.mock.calls).toEqual([
      [
        2,
        `APP: запуск отменён — Node ${process.versions.node} не входит в engines.node «>=99.0.0» (${join(root, 'package.json')})\n`,
      ],
    ]);
  });

  it('относительный from — поиск идёт от абсолютного пути и поднимается выше рабочего каталога', () => {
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
    'запись отказа бросила %s (неблокирующий stderr, закрытый пайп) — код 1 всё равно',
    (code) => {
      manifest(root, '>=999.0.0');
      write.mockImplementation(() => {
        throw Object.assign(new Error(`write ${code}`), { code });
      });

      const thrown = (() => {
        try {
          assertSupportedNode({ from: root, label: 'APP' });
          return 'без исключения';
        } catch (error) {
          return (error as Error).message;
        }
      })();

      // Отказ старта важнее строки о нём: без кода 1 процесс пошёл бы дальше
      // на неподдерживаемом Node (или упал бы чужим исключением записи).
      expect({ thrown, exit: exit.mock.calls, writes: write.mock.calls.length }).toEqual({
        thrown: 'exit 1',
        exit: [[1]],
        writes: 1,
      });
    },
  );

  it('манифеста нет ни в одном каталоге выше — отказ, а не пропуск', () => {
    // Предусловие фикстуры: выше временного каталога манифеста нет. Если
    // есть — тест падает здесь с названной причиной, а не проверяет не то.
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
        `APP: запуск отменён — package.json не найден ни в одном каталоге выше ${root} — поддерживаемую версию Node не определить\n`,
      ],
    ]);
  });
});

describe('unsupportedNodeReason: отказ старта на Node вне engines.node', () => {
  const manifest = (engines: unknown): string => JSON.stringify({ name: 'x', engines });

  it('версия в диапазоне — причины нет; ниже границы — причина с версией и диапазоном', () => {
    // Контроль в обе стороны: одна и та же граница пускает 24.0.0 и 24.21.0
    // (образ) и не пускает 22.12.0 и 23.99.99.
    const text = manifest({ node: '>=24.0.0' });

    expect(unsupportedNodeReason('24.0.0', text, 'package.json')).toBeNull();
    expect(unsupportedNodeReason('24.21.0', text, 'package.json')).toBeNull();
    expect(unsupportedNodeReason('22.12.0', text, 'package.json')).toBe(
      'Node 22.12.0 не входит в engines.node «>=24.0.0» (package.json)',
    );
    expect(unsupportedNodeReason('23.99.99', text, 'package.json')).toBe(
      'Node 23.99.99 не входит в engines.node «>=24.0.0» (package.json)',
    );
  });

  it('«не смогли определить» — отказ, а не пропуск', () => {
    expect(unsupportedNodeReason('24.11.0', '{', 'p')).toMatch(/^p: не JSON/);
    expect(unsupportedNodeReason('24.11.0', 'null', 'p')).toMatch(/^p: манифест не объект \(null\)/);
    expect(unsupportedNodeReason('24.11.0', manifest(undefined), 'p')).toMatch(/engines\.node не задан/);
    expect(unsupportedNodeReason('24.11.0', manifest({ node: 24 }), 'p')).toMatch(/engines\.node не задан/);
    expect(unsupportedNodeReason('24.11.0', '"x"', 'p')).toMatch(/^p: манифест не объект \(string\)/);
    // engines задан, но не объектом — своя причина, а не «engines.node не задан».
    for (const [engines, kind] of [
      ['>=24.0.0', 'string'],
      [['>=24.0.0'], 'массив'],
      [24, 'number'],
      [null, 'null'],
    ] as const) {
      const reason = unsupportedNodeReason('24.11.0', manifest(engines), 'p') ?? '';
      expect(reason).toMatch(new RegExp(`^p: engines не объект \\(${kind}\\)`));
      expect(reason).not.toContain('engines.node не задан');
    }
    // Контроль: engines-объект без node — по-прежнему «engines.node не задан».
    expect(unsupportedNodeReason('24.11.0', manifest({ npm: '>=10' }), 'p')).toMatch(
      /^p: engines\.node не задан —/,
    );
    // `>=24` с 0.2.0 — законная частичная запись; неразборная — `latest`.
    expect(unsupportedNodeReason('24.11.0', manifest({ node: 'latest' }), 'p')).toMatch(/не разобрать/);
    expect(unsupportedNodeReason('24.11.0', manifest({ node: '>=24' }), 'p')).toBeNull();
    // Предрелизная сборка node: в диапазон без метки не входит — отказ с причиной про метку (0.4.0).
    expect(unsupportedNodeReason('25.0.0-pre', manifest({ node: '>=24.0.0' }), 'p')).toMatch(
      /предрелизная или ночная сборка/,
    );
  });
});
