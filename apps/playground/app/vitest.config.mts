import { viewTests } from '@buffcore/ui/vitest';
import { coverage, maxWorkers } from '../../../vitest.shared.ts';

// The app's logic without a device (e.g. `src/titles/suggest-title.ts`) and its views as HTML, on
// @buffcore/ui's view-test preset; the wired screens are checked by the prototype snapshot and the
// gate, in a browser.
export default viewTests({
  maxWorkers,
  include: ['src/**/*.test.{ts,tsx}'],
  // Floors (docs/TESTING.md): when coverage rises, raise them in the same commit.
  coverage: coverage({ lines: 41, branches: 50, functions: 30, statements: 41 }),
});
