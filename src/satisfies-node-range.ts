import { NODE_RANGE_OPERATOR } from './constants/node-range-operator.constant';
import type { NodeVersionTuple } from './parse-node-range';
import { parseNodeRange } from './parse-node-range';

const NODE_VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

const compare = (a: NodeVersionTuple, b: NodeVersionTuple): number =>
  a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/**
 * Whether a node version (`X.Y.Z`) is within an `engines.node` range. The syntax is
 * npm semver ranges in full (`~`, `^`, `x`/`X`/`*`, partial versions,
 * hyphen ranges, `||`), the parsing is `parseNodeRange`.
 *
 * Our own implementation, not the semver package at runtime: semver answers "lets everything through" on an empty notation,
 * `*` and `>=24.0.0 ||`, and silently treats an unparsable notation as
 * "does not let through". Here both are a REFUSAL (it throws): "could not
 * parse", "no bound is set" and "the version is outside the range" are different answers.
 * Agreement with semver on the accepted notations is checked by an oracle test.
 *
 * One parser for everyone who judges engines: the startup refusal
 * (`assertSupportedNode`) and the gates (`node-version-floor` in `@hoshinotatsuya/arch-gates`,
 * project gates of Node support by a client package). A second parser
 * would diverge from the first exactly on the notation that one lets through and the other
 * does not. Previously — the hand-written `NodeRuntime.satisfiesRange` and a copy in arch-gates
 * 0.3.0.
 */
export function satisfiesNodeRange(version: string, range: string): boolean {
  const match = NODE_VERSION.exec(version);
  if (match === null) {
    throw new Error(`not an X.Y.Z version: '${version}'`);
  }
  const target: NodeVersionTuple = [Number(match[1]), Number(match[2]), Number(match[3])];

  // The WHOLE notation is parsed first, then evaluated: otherwise the answer to garbage
  // would depend on the version (garbage after a satisfied `||` would not be noticed at all).
  return parseNodeRange(range).some((set) =>
    set.every(({ operator, version: bound }) => {
      const order = compare(target, bound);
      switch (operator) {
        case NODE_RANGE_OPERATOR.greaterOrEqual:
          return order >= 0;
        case NODE_RANGE_OPERATOR.greater:
          return order > 0;
        case NODE_RANGE_OPERATOR.lessOrEqual:
          return order <= 0;
        case NODE_RANGE_OPERATOR.less:
          return order < 0;
        default:
          return order === 0;
      }
    }),
  );
}
