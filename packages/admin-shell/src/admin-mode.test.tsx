import { render } from '@testing-library/react';
import { Profiler } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { createAdmin } from './admin.tsx';
import { product } from './test/helpers.tsx';

afterEach(() => {
  localStorage.removeItem('ape.admin.mode');
  document.documentElement.removeAttribute('data-mode');
  vi.unstubAllGlobals();
});

it.each([null, 'system'])('commits the dark toggle first with stored mode %s', (mode) => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(prefers-color-scheme: dark)',
    addEventListener() {},
    removeEventListener() {},
  }));
  if (mode !== null) localStorage.setItem('ape.admin.mode', mode);
  const html = document.documentElement;
  html.dataset.mode = 'light';
  const Admin = createAdmin({
    apiUrl: 'http://api.test',
    product,
    fetch: () => new Promise<Response>(() => {}),
  });
  const container = document.createElement('div');
  const commits: (string | null | undefined)[] = [];
  const { unmount } = render(
    <Profiler
      id="admin"
      onRender={() => {
        commits.push(
          container.querySelector('button[aria-label="Dark"]')?.getAttribute('aria-pressed'),
        );
      }}
    >
      <Admin />
    </Profiler>,
    { container },
  );
  unmount();
  expect(commits[0]).toBe('true');
  expect(commits.every((pressed) => pressed === 'true')).toBe(true);
  expect(html.dataset.mode).toBe('dark');
});
