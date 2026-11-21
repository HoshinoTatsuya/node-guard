/** Требования к среде шире версии Node — проверяются на старте вместе с `engines`. */
export interface NodeEnvironmentRequirements {
  /** Нижняя граница OpenSSL (`3.0`, `3.0.7`, у 1.x — с буквой: `1.1.1w`): TLS 1.3, алгоритмы, исправления. */
  readonly minOpenssl?: string;
  /** Полный ICU обязателен: локали, кроме английской (форматы дат, сортировка). */
  readonly fullIcu?: boolean;
  /** Платформы, на которых процесс может стартовать (`linux`, `darwin`, `win32`…). */
  readonly platforms?: readonly string[];
  /** Архитектуры (`x64`, `arm64`…): нативный модуль чужой архитектуры падает посреди работы. */
  readonly arches?: readonly string[];
  /**
   * Куча V8 (`heap_size_limit`) не больше потолка памяти cgroup: иначе сборщик
   * мусора не успевает до OOM-killer. Потолка cgroup нет — выполнено.
   */
  readonly heapWithinCgroup?: boolean;
}
