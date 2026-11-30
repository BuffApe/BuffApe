// The app's prototype pages: /prototype opens the home (with the URL's look, no panel), and a
// production build sends it home. The home itself is the template's `prototype/home.tsx`.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import '../themes.ts';

vi.mock('expo-router', () => ({
  Redirect: ({ href }: { href: string }) => <a href={href}>App</a>,
  useLocalSearchParams: () => ({ embed: '1', mode: 'light', locale: 'en', scale: '1' }),
}));

describe('the prototype pages', () => {
  it('opens the app at /prototype, without the panel', async () => {
    const { HomeRoute } = await import('./home-route.tsx');
    const page = renderToStaticMarkup(<HomeRoute />);
    expect(page).toContain('Sign in');
    expect(page).not.toContain('Prototype controls');
  }, 30_000);

  it('sends a production build to the app', async () => {
    vi.stubGlobal('__DEV__', false);
    try {
      const { default: Route } = await import('../app/prototype.tsx');
      expect(renderToStaticMarkup(<Route />)).toContain('href="/"');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
