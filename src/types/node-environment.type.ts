/** The process environment: what is checked at startup and goes into the report. */
export interface NodeEnvironment {
  /** `process.versions.node`. */
  readonly node: string;
  /** `process.versions.v8`. */
  readonly v8: string;
  /** `process.versions.openssl` (`3.0.17+quic`); absent — a build without crypto. */
  readonly openssl: string | undefined;
  /** `process.versions.icu`; absent — a build without Intl. */
  readonly icu: string | undefined;
  /** Full ICU data (all locales), not only English (`small-icu`). */
  readonly fullIcu: boolean;
  /** `process.platform`. */
  readonly platform: string;
  /** `process.arch`. */
  readonly arch: string;
  /** The V8 heap cap, bytes (`v8.getHeapStatistics().heap_size_limit`). */
  readonly heapLimitBytes: number;
  /** The cgroup memory cap, bytes; null — there is no cap or this is not Linux. */
  readonly cgroupMemoryBytes: number | null;
  /** Cores available to the process. */
  readonly cpus: number;
}
