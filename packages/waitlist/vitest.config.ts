import { viewTests } from '@buffcore/ui/vitest';
import { coverage, maxWorkers } from '../../vitest.shared.ts';

// The views on @buffcore/ui's view-test preset (React Native Web and the console's DOM, in jsdom);
// the server's tests say `@vitest-environment node` and each runs on its own database.
export default viewTests({
  maxWorkers,
  setupFiles: ['./test/setup.ts'],
  hookTimeout: 60_000,
  testTimeout: 60_000,
  // Floors (docs/TESTING.md): when coverage rises, raise them in the same commit.
  coverage: coverage({ lines: 98, branches: 94, functions: 96, statements: 98 }),
});
