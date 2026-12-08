// The real shell loads a language beyond English and Spanish for itself and its extensions: when
// someone picks it (`setLocale`), and at start for the device's language, before anything shows.
import { useLocale, useT } from '@buffcore/i18n/react';
import { themes } from '@buffcore/tokens';
import { Text } from '@buffcore/ui';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { routeApi } from '../test/route-api.tsx';

const device = vi.hoisted(() => ({ tag: 'en-US' }));
// The extension's French arrives when a test lets it.
let arrives = Promise.withResolvers<void>();
vi.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: device.tag }] }));
vi.mock('./lang/fr.ts', () => ({ default: { 'shell.signIn.title': 'Titre inventé' } }));

const { createAppShell, defineAppExtension } = await import('./index.ts');
const { configureThemes } = await import('./themes.ts');
const { START_WAIT_MS } = await import('./languages.ts');

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
afterEach(() => {
  cleanup();
  device.tag = 'en-US';
});

const notes = defineAppExtension({
  key: 'notes',
  catalog: { en: { 'notes.title': 'Notes' } },
  languages: {
    fr: async () => {
      await arrives.promise;
      // A string outside the extension's key is left out: it never replaces the shell's.
      return { default: { 'notes.title': 'Notes inventées', 'shell.signIn.email': 'Volé' } };
    },
  },
});

const seen: string[] = [];
let pick: (locale: string) => Promise<unknown> = async () => undefined;
function Probe() {
  const t = useT();
  pick = useLocale().setLocale;
  const words = `${t('shell.signIn.title')} / ${t('notes.title')} / ${t('shell.signIn.email')}`;
  seen.push(words);
  return <Text>{words}</Text>;
}

function showShell() {
  seen.length = 0;
  arrives = Promise.withResolvers<void>();
  const { AppShell } = createAppShell({
    api: { baseUrl: 'http://api.test', fetch: routeApi([]).fetch },
    product: { name: 'langs', locales: ['en', 'es', 'fr'] },
    extensions: [notes],
  });
  render(
    <AppShell open>
      <Probe />
    </AppShell>,
  );
}

describe("the shell's and its extensions' strings in a language loaded on demand", () => {
  it('shows both in the language picked', async () => {
    showShell();
    expect(await screen.findByText('Sign in / Notes / Email')).toBeTruthy();
    arrives.resolve();
    await act(() => pick('fr'));
    expect(await screen.findByText('Titre inventé / Notes inventées / Email')).toBeTruthy();
  });

  it("shows the device's language at start, never English first", async () => {
    device.tag = 'fr-FR';
    showShell();
    await act(async () => {});
    expect(screen.queryByText(/Sign in/)).toBeNull();
    await act(async () => arrives.resolve());
    expect(await screen.findByText('Titre inventé / Notes inventées / Email')).toBeTruthy();
    expect(seen.filter((words) => words.includes('Sign in'))).toEqual([]);
  });

  it('shows English when the start language hangs, and switches when it arrives', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      device.tag = 'fr-FR';
      showShell();
      await act(() => vi.advanceTimersByTimeAsync(START_WAIT_MS - 100));
      expect(screen.queryByText(/Email/)).toBeNull();
      await act(() => vi.advanceTimersByTimeAsync(200));
      expect(screen.getByText(/Notes \/ Email$/)).toBeTruthy();
      await act(async () => arrives.resolve());
      await act(() => vi.advanceTimersByTimeAsync(10));
      expect(screen.getByText('Titre inventé / Notes inventées / Email')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});
