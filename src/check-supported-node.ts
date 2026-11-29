// Without the `node:` scheme: require('node:fs') exists only since Node 14.18/16, and the guard
// must run and refuse with a reason on the very Node it rejects.
// biome-ignore lint/style/useNodejsImportProtocol: see the comment above
import { existsSync, readFileSync } from 'fs';
// biome-ignore lint/style/useNodejsImportProtocol: see the comment above
import { dirname, join, resolve } from 'path';

import { nodeEnvironmentReasons } from './node-environment-reasons';
import { readNodeEnvironment } from './read-node-environment';
import type { NodeEnvironment } from './types/node-environment.type';
import type { NodeEnvironmentRequirements } from './types/node-environment-requirements.type';
import { unsupportedNodeReason } from './unsupported-node-reason';

/** Workspace root markers: manifests above it are no longer ours. */
const WORKSPACE_ROOT_MARKERS = ['pnpm-workspace.yaml', 'lerna.json', 'rush.json'] as const;
/** The repository root: `.git` is a directory, for a worktree and a submodule it is a file. */
const REPOSITORY_ROOT_MARKER = '.git';

/** The check result: whether the process may start on this Node version. */
export type SupportedNodeCheck =
  | { readonly ok: true; readonly manifestPath: string; readonly range: string }
  | { readonly ok: false; readonly reason: string };

export interface SupportedNodeCheckOptions {
  /** The directory from which the manifest is searched: the `__dirname` of the PROJECT's module. */
  readonly from: string;
  /** The version `X.Y.Z` being checked; `process.versions.node` by default. */
  readonly version?: string;
  /** Requirements to the environment beyond the version: OpenSSL, full ICU, platform, architecture. */
  readonly environment?: NodeEnvironmentRequirements;
  /** The environment for checking the requirements; the current process's by default. */
  readonly facts?: Pick<NodeEnvironment, 'openssl' | 'icu' | 'fullIcu' | 'platform' | 'arch'> &
    Partial<Pick<NodeEnvironment, 'heapLimitBytes' | 'cgroupMemoryBytes'>>;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * A check without side effects: neither a write to stderr nor `process.exit` — for
 * gates, health endpoints and tests. `assertSupportedNode` is the same check
 * plus a startup refusal.
 *
 * The manifest is the nearest package.json above `from` in which `engines.node`
 * IS SET. In a monorepo a workspace package usually does not write engines —
 * the root sets it; the nearest manifest without engines is skipped
 * instead of turning into an "engines.node is not set" refusal for a package where it is not
 * supposed to be. The walk up stops:
 *  - at a manifest with `engines.node` — its range judges (the nearest one wins);
 *  - at a manifest that cannot be read, is not JSON or has `engines` of the wrong shape —
 *    a REFUSAL: "could not read" does not mean "there are no engines there";
 *  - at a workspace root (`workspaces` in the manifest,
 *    `pnpm-workspace.yaml`, `lerna.json`, `rush.json` — also in a directory
 *    without package.json) without engines —
 *    a refusal: a manifest ABOVE the repository root belongs to something else
 *    (the home directory, a neighbouring project), and it must not judge;
 *  - at a repository root (`.git` next to it) without engines — a refusal for the same reason:
 *    a repository without workspace markers would otherwise hand the decision
 *    to the home directory's manifest;
 *  - at the file system root — a refusal.
 *
 * `from` is passed by the PROJECT: a search from the package directory would find
 * `node_modules/@hoshinotatsuya/node-guard/package.json`.
 */
export function checkSupportedNode(options: SupportedNodeCheckOptions): SupportedNodeCheck {
  const version = options.version ?? process.versions.node;
  // A relative path: dirname('.') === '.', and the walk up would stop at it.
  const from = resolve(options.from);
  const skipped: string[] = [];
  /** Manifests where only devEngines.runtime is set instead of engines.node. */
  const devEnginesOnly: string[] = [];
  /** A hint for the refusal: devEngines.runtime describes the development environment, not the startup one. */
  const devEnginesHint = (): string =>
    devEnginesOnly.length === 0
      ? ''
      : `; in ${devEnginesOnly.join(', ')} only devEngines.runtime is set — it describes the development environment (pnpm/npm), checking the startup needs engines.node`;
  const refuseAtWorkspaceRoot = (directory: string): SupportedNodeCheck => ({
    ok: false,
    reason: `engines.node is not set in any package.json from ${from} to the workspace root ${directory}${skipped.length > 0 ? ` (checked: ${skipped.join(', ')})` : ''} — the supported Node version cannot be determined${devEnginesHint()}`,
  });

  for (let directory = from; ; directory = dirname(directory)) {
    const manifestPath = join(directory, 'package.json');
    if (existsSync(manifestPath)) {
      let text: string;
      let manifest: unknown;
      try {
        text = readFileSync(manifestPath, 'utf8');
      } catch (error) {
        return { ok: false, reason: `${manifestPath}: cannot be read (${messageOf(error)})` };
      }
      try {
        manifest = JSON.parse(text);
      } catch {
        // The "not JSON" reason is worded by unsupportedNodeReason — one for all.
        return { ok: false, reason: unsupportedNodeReason(version, text, manifestPath) ?? manifestPath };
      }
      const engines = isObject(manifest) ? manifest.engines : undefined;
      const declared = engines !== undefined && (!isObject(engines) || engines.node !== undefined);
      if (!isObject(manifest) || declared) {
        // The manifest is not an object or engines is set (including of the wrong shape) —
        // it judges: skipping would turn "could not parse" into "let us look higher".
        const reason = unsupportedNodeReason(version, text, manifestPath);
        if (reason !== null) {
          return { ok: false, reason };
        }
        const environmentReasons =
          options.environment === undefined
            ? []
            : nodeEnvironmentReasons(options.environment, options.facts ?? readNodeEnvironment());
        return environmentReasons.length === 0
          ? { ok: true, manifestPath, range: String(isObject(engines) ? engines.node : '') }
          : { ok: false, reason: `the environment does not fit: ${environmentReasons.join('; ')}` };
      }
      skipped.push(manifestPath);
      if (isObject(manifest.devEngines) && manifest.devEngines.runtime !== undefined) {
        devEnginesOnly.push(manifestPath);
      }
      if (manifest.workspaces !== undefined) {
        return refuseAtWorkspaceRoot(directory);
      }
    }
    // A workspace root marker — also in a directory WITHOUT package.json
    // (`pnpm-workspace.yaml` in a root without a manifest): manifests above it belong to others.
    if (WORKSPACE_ROOT_MARKERS.some((marker) => existsSync(join(directory, marker)))) {
      return refuseAtWorkspaceRoot(directory);
    }
    if (existsSync(join(directory, REPOSITORY_ROOT_MARKER))) {
      return {
        ok: false,
        reason: `engines.node is not set in any package.json from ${from} to the repository root ${directory}${skipped.length > 0 ? ` (checked: ${skipped.join(', ')})` : ''} — the supported Node version cannot be determined${devEnginesHint()}`,
      };
    }
    if (dirname(directory) === directory) {
      break;
    }
  }

  return {
    ok: false,
    reason:
      skipped.length === 0
        ? `package.json was not found in any directory above ${from} — the supported Node version cannot be determined`
        : `engines.node is not set in any package.json above ${from} (checked: ${skipped.join(', ')}) — the supported Node version cannot be determined${devEnginesHint()}`,
  };
}
