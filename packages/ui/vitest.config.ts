import { coverage, maxWorkers } from '../../vitest.shared.ts';
import { viewTests } from './src/vitest/index.ts';

/**
 * The view-test preset this package ships (`@buffcore/ui/vitest`): React Native Web in jsdom, so
 * one runner serves the whole repository and components render to the DOM @testing-library/react
 * queries by role and name. (React Native Testing Library needs Jest's React Native preset, which
 * Vitest can't load.)
 */
export default viewTests({
  maxWorkers,
  // Floors (docs/TESTING.md): when coverage rises, raise them in the same commit.
  coverage: coverage({ lines: 100, branches: 87, functions: 99, statements: 99 }),
});
