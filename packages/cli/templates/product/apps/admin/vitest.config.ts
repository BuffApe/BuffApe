import { viewTests } from '@buffcore/ui/vitest';
import { coverage, maxWorkers } from '../../vitest.shared.ts';

// Views in jsdom (docs/TESTING.md). Floors: when coverage rises, raise them in the same commit.
export default viewTests({
  maxWorkers,
  coverage: coverage({ lines: 0, branches: 0, functions: 0, statements: 0 }),
});
