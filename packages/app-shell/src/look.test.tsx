import { themes } from '@buffcore/tokens';
import { render, waitFor } from '@testing-library/react';
import { useLayoutEffect } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('./context.ts', async (original) => ({
  ...(await original<typeof import('./context.ts')>()),
  useShell: () => ({ platform: 'web' }),
}));

beforeEach(() => vi.resetModules());
afterEach(() => vi.restoreAllMocks());

/** Mounts Look on a device in `device` mode; returns the text colours each commit drew. */
async function mount(
  device: 'dark' | 'light',
  props: { start?: 'light' | 'dark'; saved?: 'light' | 'dark' } = {},
) {
  const { Appearance } = await import('react-native');
  vi.spyOn(Appearance, 'getColorScheme').mockReturnValue(device);
  const { UnistylesRuntime } = await import('react-native-unistyles');
  vi.mocked(UnistylesRuntime.setTheme).mockImplementation((name) => {
    Reflect.set(UnistylesRuntime, 'themeName', name);
  });
  const { configureThemes } = await import('./themes.ts');
  configureThemes(themes.neutral, { dev: false });
  const { Look } = await import('./look.tsx');
  const { createI18n } = await import('@buffcore/i18n');
  const { I18nProvider } = await import('@buffcore/i18n/react');
  const commits: string[] = [];

  function Probe() {
    const token = UnistylesRuntime.getTheme(UnistylesRuntime.themeName).color['text-strong'];
    useLayoutEffect(() => {
      commits.push(token);
    });
    return <span style={{ color: token }} />;
  }

  render(
    <I18nProvider translator={createI18n({ catalogs: [], locale: 'en' })}>
      <Look
        prefs={{
          load: async () => (props.saved ? { mode: props.saved } : {}),
          save: async () => {},
        }}
        start={props.start}
      >
        <Probe />
      </Look>
    </I18nProvider>,
  );
  await waitFor(() => expect(commits).not.toHaveLength(0));
  return commits;
}

it.each(['dark', 'light'] as const)('commits %s tokens when content first mounts', async (mode) => {
  expect(await mount(mode)).toEqual([themes.neutral.color[mode]['text-strong']]);
});

it('opens in the product’s start mode on a dark device, and a saved choice still wins', async () => {
  expect(await mount('dark', { start: 'light' })).toEqual([
    themes.neutral.color.light['text-strong'],
  ]);
  vi.resetModules();
  const saved = await mount('dark', { start: 'light', saved: 'dark' });
  expect(saved.at(-1)).toBe(themes.neutral.color.dark['text-strong']);
});
