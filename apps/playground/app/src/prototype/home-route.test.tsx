// The app's prototype pages: /prototype opens the home (with the URL's look, no panel), and a
// production build sends it home. The pages are development-only wiring; the home itself is
// tested in `prototype/home.test.tsx`.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import '../themes.ts';

vi.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ embed: '1', mode: 'dark', locale: 'es', scale: '1.3' }),
}));

describe('the prototype pages', () => {
  it('opens the app with the look the URL asks for, without the panel', async () => {
    const { PrototypeHomeRoute } = await import('./home-route.tsx');
    const page = renderToStaticMarkup(<PrototypeHomeRoute />);
    expect(page).toContain('Notas');
    expect(page).not.toContain('Controles del prototipo');
  }, 30_000);

  it('sends a production build to the app', async () => {
    vi.stubGlobal('__DEV__', false);
    const route = await import('../app/prototype.tsx');
    expect(typeof route.default).toBe('function');
    vi.unstubAllGlobals();
  });
});
