import type { ArchConfig } from '@hoshinotatsuya/arch-gates';
import { rules } from '@hoshinotatsuya/arch-gates/rules';
import { resolve } from 'path';

/**
 * Гейты, которые пакеты семейства проверяют у потребителей, — на самом пакете.
 * Допущения «один файл — одна сущность» — храповик: `ARCH_UPDATE=1` только
 * понижает их до факта, новый нарушитель вносится правкой файла руками.
 */
const ARCH: ArchConfig = { root: resolve(__dirname, '..', '..') };

rules.oneDeclarationPerFile(ARCH, {
  allowlist: 'src/architecture/one-declaration-per-file.allowlist.json',
  minSample: 6,
});

rules.specsDoNotTimeWithWallClock(ARCH, {
  allowlist: 'src/architecture/wall-clock-in-specs.allowlist.json',
  minSample: 6,
});

rules.noEmptyDirectories(ARCH, { minVisited: 1 });

rules.typeCheckNotSuppressed(ARCH, { tsconfigs: { 'tsconfig.json': 12 } });
