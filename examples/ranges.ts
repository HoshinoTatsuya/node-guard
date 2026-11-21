// The range parser behind the check: full npm semver syntax, strict about what it cannot express.
import { normalizeNodeRange, parseNodeRange, satisfiesNodeRange } from '@hoshinotatsuya/node-guard';

satisfiesNodeRange('24.11.0', '^24.11'); // true
satisfiesNodeRange('25.0.0', '>=24.0.0 <25'); // false
normalizeNodeRange('24.x || >=26'); // '>=24.0.0 <25.0.0 || >=26.0.0'
parseNodeRange('~24.1'); // [[{ operator: '>=', version: [24, 1, 0] }, { operator: '<', version: [24, 2, 0] }]]

try {
  satisfiesNodeRange('24.0.0', '*'); // a range without bounds would accept everything
} catch (error) {
  console.log((error as Error).message);
}
