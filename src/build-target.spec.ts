import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Защита обязана ВЫПОЛНИТЬСЯ на том Node, на котором откажет: синтаксис новее
 * сорвал бы отказ ошибкой разбора, и вместо «Node 16 не входит в engines»
 * процесс упал бы на случайной строке. Замер 10.11.2026: сборка ES2019 на
 * Node 16.20.2 отказывает с причиной и кодом 1, на Node 24 — пропускает.
 * Цель сборки — закреплена здесь, чтобы её не подняли вместе с шаблоном.
 */
describe('цель сборки пакета', () => {
  it('ES2019 — исполнима на Node 16 и новее', () => {
    const config = JSON.parse(readFileSync(join(__dirname, '..', 'tsconfig.json'), 'utf8')) as {
      compilerOptions: { target: string };
    };

    expect(config.compilerOptions.target).toBe('es2019');
  });
});
