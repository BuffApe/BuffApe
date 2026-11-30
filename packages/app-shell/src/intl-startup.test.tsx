import { ensureIntl } from '@buffcore/i18n';
import { themes } from '@buffcore/tokens';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { intlLoaders } from '../../i18n/test/intl-loaders.ts';
import { routeApi } from '../test/route-api.tsx';
import { ShowCodeView } from './devices/ShowCodeView.tsx';
import { createAppShell } from './shell.tsx';
import { configureThemes } from './themes.ts';

vi.mock('@buffcore/i18n', async (load) => {
  const actual = await load<typeof import('@buffcore/i18n')>();
  return { ...actual, ensureIntl: vi.fn(actual.ensureIntl) };
});

const nativeModule = vi.hoisted(() => Promise.withResolvers<void>());
// Vitest resolves the .ts fallback. Metro selects this implementation on native.
vi.mock('../../i18n/src/intl-platform', async () => {
  await nativeModule.promise;
  return import('../../i18n/src/intl-platform.native.ts');
});

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function startShell() {
  return createAppShell({
    api: { baseUrl: 'http://api.test', fetch: routeApi([]).fetch },
    product: { name: 'test', locales: ['en', 'es'] },
    intlLoaders,
    dev: true,
  });
}

it('waits for the configured locales before rendering the device pairing view', async () => {
  const { NumberFormat, DateTimeFormat } = Intl;
  vi.stubGlobal('Intl', { NumberFormat, DateTimeFormat });
  vi.stubGlobal('navigator', { product: 'ReactNative' });
  const { AppShell, PrototypeFonts } = startShell();
  const noOp = () => {};
  const mounted = render(
    <AppShell open>
      <ShowCodeView
        code="123456"
        expiresAt="2099-01-01T00:00:00Z"
        profiles={['Alex', 'Cameron', 'Jules']}
        onNewCode={noOp}
        onDone={noOp}
        onBack={noOp}
      />
    </AppShell>,
  );

  await act(async () => {});
  expect(ensureIntl).toHaveBeenCalledExactlyOnceWith(['en', 'es'], intlLoaders);
  expect(screen.queryByText(/Alex, Cameron, and Jules/)).toBeNull();
  await act(async () => nativeModule.resolve());
  expect(await screen.findByText(/Alex, Cameron, and Jules/)).toBeTruthy();

  mounted.unmount();
  render(
    <PrototypeFonts>
      <p>Prototype</p>
    </PrototypeFonts>,
  );
  expect(screen.getByText('Prototype')).toBeTruthy();
});

it('also waits when a prototype opens outside the shell providers', async () => {
  const { promise, resolve } = Promise.withResolvers<void>();
  vi.mocked(ensureIntl).mockReturnValueOnce(promise);
  const { PrototypeFonts } = startShell();
  render(
    <PrototypeFonts>
      <p>Scene</p>
    </PrototypeFonts>,
  );
  expect(screen.queryByText('Scene')).toBeNull();
  await act(async () => resolve());
  expect(screen.getByText('Scene')).toBeTruthy();
});
