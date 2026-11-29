import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { checkSupportedNode } from './check-supported-node';
import type { NodeEnvironmentRequirements } from './types/node-environment-requirements.type';

/**
 * A setting value on which `String()` / `JSON.stringify` throw
 * (no prototype, BigInt, a cycle): the gate refusal text is built without TypeError —
 * otherwise a clear refusal ("a typo in the requirements", "the environment does not fit")
 * would be replaced by "Cannot convert object to primitive value".
 */
describe('checkSupportedNode: the refusal text on a "strange" value does not throw', () => {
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
    throw new Error('did not throw');
  };
  const cyclic = (): unknown => {
    const value: Record<string, unknown> = {};
    value.self = value;
    return value;
  };
  // JSON.stringify throws on a cycle, String() on a value without a prototype: both fallback paths at once.
  const cyclicBare = (): unknown => {
    const value = Object.create(null) as Record<string, unknown>;
    value.self = value;
    return value;
  };

  it.each([
    ['platforms', 'BigInt', (): unknown => BigInt(1), '1'],
    ['platforms', 'a cycle', cyclic, '[object Object]'],
    ['platforms', 'a cycle without a prototype', cyclicBare, '[object Object]'],
    [
      'arches',
      'with a throwing toJSON',
      (): unknown => ({
        toJSON: (): never => {
          throw new Error('toJSON');
        },
      }),
      '[object Object]',
    ],
  ])('%s: %s — an exception with a text, not a TypeError', (name, _label, make, text) => {
    const environment = { [name]: make() } as unknown as NodeEnvironmentRequirements;
    expect(thrown(() => checkSupportedNode({ from, version: '24.0.0', environment, facts: FACTS }))).toEqual({
      name: 'Error',
      message: `${name} must be a non-empty list, got ${text}`,
    });
  });

  it('minOpenssl without a prototype — an exception with a text, not a TypeError', () => {
    const environment = { minOpenssl: Object.create(null) } as NodeEnvironmentRequirements;
    expect(thrown(() => checkSupportedNode({ from, version: '24.0.0', environment, facts: FACTS }))).toEqual({
      name: 'Error',
      message:
        'minOpenssl must be a version X.Y, X.Y.Z or X.Y.Z with a letter patch (1.1.1w), got "[object Object]"',
    });
  });

  it('the environment OpenSSL without a prototype — the reason "cannot be determined", not a TypeError', () => {
    const facts = { ...FACTS, openssl: Object.create(null) as string };
    expect(
      checkSupportedNode({ from, version: '24.0.0', environment: { minOpenssl: '3.0' }, facts }),
    ).toEqual({
      ok: false,
      reason:
        'the environment does not fit: the OpenSSL version cannot be determined ("[object Object]"), ≥ 3.0 is required',
    });
  });

  it.each([
    ['platforms', 'platform linux'],
    ['arches', 'architecture x64'],
  ])('%s with a value without a prototype — a reason with a text, not a TypeError', (name, head) => {
    const environment = { [name]: ['win32', Object.create(null)] } as unknown as NodeEnvironmentRequirements;
    expect(checkSupportedNode({ from, version: '24.0.0', environment, facts: FACTS })).toEqual({
      ok: false,
      reason: `the environment does not fit: ${head} is not among the allowed ones (win32, [object Object])`,
    });
  });

  it('a version without a prototype — a refusal with a reason, not a TypeError', () => {
    expect(checkSupportedNode({ from, version: Object.create(null) as string })).toEqual({
      ok: false,
      reason: `the Node version is not a string (object) — it cannot be checked against engines.node ">=24" (${join(from, 'package.json')})`,
    });
  });
});
