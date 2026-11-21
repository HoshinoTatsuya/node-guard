// The same check without side effects — for health endpoints, gates and tests — plus the startup report line.
import { checkSupportedNode, nodeEnvironmentReport } from '@hoshinotatsuya/node-guard';

console.log(nodeEnvironmentReport());
// node 24.22.1 (v8 13.6.233.10, openssl 3.0.17, icu 77.1 полный) linux/x64, куча V8 2096 МиБ, cgroup 512 МиБ, ядер 2

const check = checkSupportedNode({ from: __dirname, version: '22.11.0' });
if (check.ok) {
  console.log(`engines.node "${check.range}" from ${check.manifestPath} accepts 22.11.0`);
} else {
  console.log(`refused: ${check.reason}`);
}
