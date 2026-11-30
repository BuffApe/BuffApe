import { coverage, maxWorkers } from '../../vitest.shared.ts';
import { viewTests } from '../ui/src/vitest/index.ts';

/** `@buffcore/ui`'s view-test preset, with in-memory Expo modules. */
export default viewTests({
  maxWorkers,
  setupFiles: ['./test/setup.ts'],
  // The prototype home renders a whole app; under a full run's load it can take seconds.
  testTimeout: 30_000,
  // Floors (docs/TESTING.md): when coverage rises, raise them in the same commit.
  coverage: coverage({ lines: 94, branches: 85, functions: 90, statements: 90 }),
});
