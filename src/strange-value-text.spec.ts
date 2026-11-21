import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { checkSupportedNode } from './check-supported-node';
import type { NodeEnvironmentRequirements } from './types/node-environment-requirements.type';

/**
 * Значение настройки, у которого `String()` / `JSON.stringify` бросают
 * (без прототипа, BigInt, цикл): текст отказа гейта строится без TypeError —
 * иначе понятный отказ («опечатка в требованиях», «среда не подходит»)
 * подменялся бы «Cannot convert object to primitive value».
 */
describe('checkSupportedNode: текст отказа на «странном» значении не бросает', () => {
  const FACTS = {
    openssl: '3.0.17',
    icu: '77.1',
    fullIcu: true,
    platform: 'linux',
    arch: 'x64',
  } as const;
  let from = '';
  beforeEach(() => {
    from = mkdtempSync(join(tmpdir(), 'node-guard-strange-'));
    writeFileSync(join(from, 'package.json'), JSON.stringify({ engines: { node: '>=24' } }));
  });
  afterEach(() => rmSync(from, { recursive: true, force: true }));

  const thrown = (run: () => unknown): { name: string; message: string } => {
    try {
      run();
    } catch (error) {
      const { name, message } = error as Error;
      return { name, message };
    }
    throw new Error('не бросило');
  };
  const cyclic = (): unknown => {
    const value: Record<string, unknown> = {};
    value.self = value;
    return value;
  };
  // JSON.stringify бросает на цикле, String() — на значении без прототипа: оба запасных пути разом.
  const cyclicBare = (): unknown => {
    const value = Object.create(null) as Record<string, unknown>;
    value.self = value;
    return value;
  };

  it.each([
    ['platforms', 'BigInt', (): unknown => BigInt(1), '1'],
    ['platforms', 'цикл', cyclic, '[object Object]'],
    ['platforms', 'цикл без прототипа', cyclicBare, '[object Object]'],
    [
      'arches',
      'с бросающим toJSON',
      (): unknown => ({
        toJSON: (): never => {
          throw new Error('toJSON');
        },
      }),
      '[object Object]',
    ],
  ])('%s: %s — исключение с текстом, а не TypeError', (name, _label, make, text) => {
    const environment = { [name]: make() } as unknown as NodeEnvironmentRequirements;
    expect(thrown(() => checkSupportedNode({ from, version: '24.0.0', environment, facts: FACTS }))).toEqual({
      name: 'Error',
      message: `${name} — непустой список, получено ${text}`,
    });
  });

  it('minOpenssl без прототипа — исключение с текстом, а не TypeError', () => {
    const environment = { minOpenssl: Object.create(null) } as NodeEnvironmentRequirements;
    expect(thrown(() => checkSupportedNode({ from, version: '24.0.0', environment, facts: FACTS }))).toEqual({
      name: 'Error',
      message:
        'minOpenssl — версия X.Y, X.Y.Z или X.Y.Z с буквенным патчем (1.1.1w), получено «[object Object]»',
    });
  });

  it('OpenSSL среды без прототипа — причина «не определить», а не TypeError', () => {
    const facts = { ...FACTS, openssl: Object.create(null) as string };
    expect(
      checkSupportedNode({ from, version: '24.0.0', environment: { minOpenssl: '3.0' }, facts }),
    ).toEqual({
      ok: false,
      reason: 'среда не подходит: версию OpenSSL не определить («[object Object]»), требуется ≥ 3.0',
    });
  });

  it.each([
    ['platforms', 'платформа linux'],
    ['arches', 'архитектура x64'],
  ])('%s со значением без прототипа — причина с текстом, а не TypeError', (name, head) => {
    const environment = { [name]: ['win32', Object.create(null)] } as unknown as NodeEnvironmentRequirements;
    expect(checkSupportedNode({ from, version: '24.0.0', environment, facts: FACTS })).toEqual({
      ok: false,
      reason: `среда не подходит: ${head} вне разрешённых (win32, [object Object])`,
    });
  });

  it('версия без прототипа — отказ с причиной, а не TypeError', () => {
    expect(checkSupportedNode({ from, version: Object.create(null) as string })).toEqual({
      ok: false,
      reason: `Node версии не строкой (object) — она не сверяется с engines.node «>=24» (${join(from, 'package.json')})`,
    });
  });
});
