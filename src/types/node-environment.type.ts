/** Среда процесса: то, что проверяется на старте и попадает в отчёт. */
export interface NodeEnvironment {
  /** `process.versions.node`. */
  readonly node: string;
  /** `process.versions.v8`. */
  readonly v8: string;
  /** `process.versions.openssl` (`3.0.17+quic`); нет — сборка без crypto. */
  readonly openssl: string | undefined;
  /** `process.versions.icu`; нет — сборка без Intl. */
  readonly icu: string | undefined;
  /** Полные данные ICU (все локали), а не только английская (`small-icu`). */
  readonly fullIcu: boolean;
  /** `process.platform`. */
  readonly platform: string;
  /** `process.arch`. */
  readonly arch: string;
  /** Потолок кучи V8, байт (`v8.getHeapStatistics().heap_size_limit`). */
  readonly heapLimitBytes: number;
  /** Потолок памяти cgroup, байт; null — потолка нет или это не Linux. */
  readonly cgroupMemoryBytes: number | null;
  /** Ядер, доступных процессу. */
  readonly cpus: number;
}
