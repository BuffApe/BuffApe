import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';

const useFonts = vi.hoisted(() => vi.fn<() => [boolean, Error | null]>());
vi.mock('expo-font', () => ({ useFonts }));
vi.mock('../extensions.gen.ts', () => ({ extensions: [] }));
vi.mock('expo-router', () => ({
  usePathname: () => '/_scene',
  Stack: () => <p>Scene content</p>,
}));

const assets = createRequire(resolve('src/fonts.ts'));
let Layout: typeof import('../app/_layout.tsx').default;
let fonts: typeof import('../fonts.ts').fonts;

beforeAll(async () => {
  // Metro's asset require returns a font source. Resolve the same file in the view tests.
  vi.stubGlobal('require', assets.resolve);
  vi.stubGlobal('__DEV__', true);
  ({ fonts } = await import('../fonts.ts'));
  ({ default: Layout } = await import('../app/_layout.tsx'));
});
afterEach(() => {
  useFonts.mockReset();
});
afterAll(() => {
  vi.unstubAllGlobals();
});

it('maps the playground font families to their bundled assets', () => {
  expect(fonts).toEqual({
    Inter: assets.resolve('../assets/fonts/InterVariable.ttf'),
    'IBM Plex Mono': assets.resolve('../assets/fonts/IBMPlexMono.ttf'),
    'JetBrains Mono': assets.resolve('../assets/fonts/JetBrainsMono.ttf'),
  });
});

it('passes the playground fonts to the prototype wrapper and shows the scene when ready', () => {
  useFonts.mockReturnValue([false, null]);
  expect(renderToStaticMarkup(<Layout />)).toBe('');
  expect(useFonts).toHaveBeenCalledWith(fonts);

  useFonts.mockReturnValue([true, null]);
  expect(renderToStaticMarkup(<Layout />)).toContain('Scene content');
});

it('shows the scene when font loading fails', () => {
  useFonts.mockReturnValue([false, new Error('Font unavailable')]);
  expect(renderToStaticMarkup(<Layout />)).toContain('Scene content');
});
