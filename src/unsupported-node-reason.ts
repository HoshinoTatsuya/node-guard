import { satisfiesNodeRange } from './satisfies-node-range';

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The kind of a value for a refusal reason: `null` and an array separately from `object`. */
const kindOf = (value: unknown): string => {
  if (value === null) {
    return 'null';
  }
  return Array.isArray(value) ? 'array' : typeof value;
};

/**
 * Why the process must not start on node version `version` (`X.Y.Z`), or
 * `null` if it is within the manifest's `engines.node`.
 *
 * The same check pnpm does with `engineStrict` / `devEngines.runtime` —
 * but for running `node` directly, bypassing pnpm (the image CMD, a migrator in compose,
 * pm2). pnpm is not involved there, and a Node replaced in the image by any means
 * would bring production up without a single line in the log.
 *
 * "Could not determine" is a refusal, not a pass: the manifest is not JSON or not
 * an object, `engines` is not an object, `engines.node` is not set, the range or the version is outside
 * the parsable syntax — each has its own reason in the answer.
 */
export function unsupportedNodeReason(
  version: string,
  manifestText: string,
  manifestPath: string,
): string | null {
  let manifest: unknown;
  try {
    manifest = JSON.parse(manifestText);
  } catch (error) {
    return `${manifestPath}: not JSON (${error instanceof Error ? error.message : String(error)})`;
  }
  // The shape comes before the field: for a string and an array `.engines` / `.node` is undefined, and
  // the reason came out as "engines.node is not set", although it is set, just of the wrong shape.
  if (!isPlainObject(manifest)) {
    return `${manifestPath}: the manifest is not an object (${kindOf(manifest)}) — the supported Node version cannot be determined`;
  }
  const { engines } = manifest;
  if (engines !== undefined && !isPlainObject(engines)) {
    return `${manifestPath}: engines is not an object (${kindOf(engines)}) — expected { "node": "<range>" }, the supported Node version cannot be determined`;
  }
  const range = engines?.node;
  if (range === undefined) {
    return `${manifestPath}: engines.node is not set — the supported Node version cannot be determined`;
  }
  if (typeof range !== 'string') {
    return `${manifestPath}: engines.node is not set as a string (${range === null ? 'null' : typeof range}) — the supported Node version cannot be determined`;
  }
  if (typeof version !== 'string') {
    // A regex check would coerce the value to a string — and on a value without a
    // prototype it would throw TypeError instead of a reason.
    return `the Node version is not a string (${kindOf(version)}) — it cannot be checked against engines.node "${range}" (${manifestPath})`;
  }
  if (/^\d+\.\d+\.\d+[-+]/.test(version)) {
    // Not "cannot parse": the version is parsed, but with a tag — and it is in no
    // range without a tag (as with semver.satisfies without includePrerelease).
    return `Node ${version} is a prerelease or nightly build: it is not within engines.node "${range}" (${manifestPath}), ranges without a tag do not let prereleases through`;
  }
  try {
    return satisfiesNodeRange(version, range)
      ? null
      : `Node ${version} is not within engines.node "${range}" (${manifestPath})`;
  } catch (error) {
    return `${manifestPath}: engines.node "${range}" against Node ${version} cannot be parsed (${error instanceof Error ? error.message : String(error)})`;
  }
}
