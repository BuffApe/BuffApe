import { viewTests } from '@buffcore/ui/vitest';
import { configDefaults } from 'vitest/config';
import { coverage, maxWorkers } from '../../vitest.shared.ts';

// Views in jsdom (docs/TESTING.md). Floors: when coverage rises, raise them in the same commit.
export default viewTests({
  maxWorkers,
  include: [...configDefaults.include, '../../prototype/*.test.ts'],
  coverage: coverage({ lines: 50, branches: 33, functions: 49, statements: 49 }),
});
