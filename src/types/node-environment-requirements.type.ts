/** Requirements to the environment beyond the Node version — checked at startup together with `engines`. */
export interface NodeEnvironmentRequirements {
  /** The lower bound of OpenSSL (`3.0`, `3.0.7`, for 1.x — with a letter: `1.1.1w`): TLS 1.3, algorithms, fixes. */
  readonly minOpenssl?: string;
  /** Full ICU is required: locales other than English (date formats, collation). */
  readonly fullIcu?: boolean;
  /** Platforms on which the process may start (`linux`, `darwin`, `win32`…). */
  readonly platforms?: readonly string[];
  /** Architectures (`x64`, `arm64`…): a native module of a foreign architecture fails in the middle of the work. */
  readonly arches?: readonly string[];
  /**
   * The V8 heap (`heap_size_limit`) no larger than the cgroup memory cap: otherwise the garbage
   * collector does not make it before the OOM killer. No cgroup cap — satisfied.
   */
  readonly heapWithinCgroup?: boolean;
}
