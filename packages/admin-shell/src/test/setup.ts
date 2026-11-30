import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

// findBy and waitFor wait up to 5 s: screens render in time alone, but not always while every
// package's tests run at once.
configure({ asyncUtilTimeout: 5000 });

afterEach(() => {
  cleanup();
  // Browser layout tests run in Node and close their own Playwright pages.
  if (typeof window === 'undefined') return;
  localStorage.clear();
  document.documentElement.removeAttribute('dir');
  document.documentElement.removeAttribute('data-mode');
  window.history.replaceState(null, '', '/');
});
