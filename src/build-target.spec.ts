import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The guard must RUN on the very Node on which it refuses: newer syntax
 * would turn the refusal into a parse error, and instead of "Node 16 is not within engines"
 * the process would crash on a random line. Measured 10.11.2026: an ES2019 build on
 * Node 16.20.2 refuses with a reason and exit code 1, on Node 24 it lets through.
 * The build target is pinned here so that it is not raised together with the template.
 */
describe('the package build target', () => {
  it('ES2019 — executable on Node 16 and newer', () => {
    const config = JSON.parse(readFileSync(join(__dirname, '..', 'tsconfig.json'), 'utf8')) as {
      compilerOptions: { target: string };
    };

    expect(config.compilerOptions.target).toBe('es2019');
  });
});
