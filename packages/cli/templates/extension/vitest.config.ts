import { viewTests } from '@buffcore/ui/vitest';
import { coverage, databaseWorkers } from '../../vitest.shared.ts';

export default viewTests({
  maxWorkers: databaseWorkers,
  hookTimeout: 30_000,
  testTimeout: 20_000,
  // Floors start at 0, as the product's own apps do: raise them as the extension's tests grow.
  coverage: coverage({ lines: 0, branches: 0, functions: 0, statements: 0 }),
});
