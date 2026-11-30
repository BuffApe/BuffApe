import { viewTests } from '@buffcore/ui/vitest';
import { coverage, maxWorkers } from '../../vitest.shared.ts';

// The views on @buffcore/ui's view-test preset (React Native Web and the console's DOM, in jsdom);
// the server's tests say `@vitest-environment node` and each runs on its own database.
export default viewTests({
  maxWorkers,
  hookTimeout: 60_000,
  testTimeout: 60_000,
  // Floors (docs/TESTING.md): when coverage rises, raise them in the same commit.
  // The wired screens (FeedbackScreen) are checked in a browser, by the prototype and the playground.
  coverage: coverage({ lines: 73, branches: 61, functions: 61, statements: 73 }),
});
