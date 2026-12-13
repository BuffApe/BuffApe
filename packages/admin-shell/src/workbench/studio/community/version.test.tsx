// The version notice in the studio (C3): the chip's states, the What's new sheet, the security line,
// "Now in your studio", the Settings switch and the upgrade asked of the agent. English and Spanish.
import type { VersionAnswer, VersionNews } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StudioLook } from '../../../components/look.ts';
import { adminCatalog } from '../../../i18n/index.ts';
import { SettingsSheet } from '../frame/SettingsSheet.tsx';
import { useTurnDraft } from '../frame/useTurnDraft.ts';
import { studioCatalog } from '../i18n/index.ts';
import { VersionBanner } from './VersionBanner.tsx';
import { VersionChip } from './VersionChip.tsx';
import { VersionProvider } from './VersionProvider.tsx';
import { versionActions } from './version-actions.ts';

const product = { name: 'Notes', branch: 'main', agent: { name: 'Codex', line: '' } };
const line = (n: number) => ({ kind: 'new' as const, text: `Line ${n}` });

function news(over: Partial<VersionNews> = {}): VersionNews {
  return {
    product: 'Studio',
    current: '0.8.47',
    latest: '0.8.53',
    behind: 6,
    security: false,
    lines: Array.from({ length: 13 }, (_, n) => line(n + 1)),
    stepsFor: [],
    skipped: false,
    changelogUrl: 'https://github.com/o/r/blob/v0.8.53/CHANGELOG.md',
    ...over,
  };
}

function fake(first: VersionAnswer, after: (body: unknown) => VersionAnswer = () => first) {
  return {
    read: vi.fn(async () => first),
    act: vi.fn(async (body: unknown) => after(body)),
  };
}

afterEach(cleanup);

describe.each(['en', 'es'])('%s: the version notice', (locale) => {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale });
  const t = (key: string, values?: Record<string, unknown>) => translator.t(locale, key, values);
  const wrap = (ui: ReactNode) => render(<I18nProvider translator={translator}>{ui}</I18nProvider>);
  const studio = (actions?: ReturnType<typeof fake>, onUpgrade?: (text: string) => void) =>
    wrap(
      <VersionProvider actions={actions} onUpgrade={onUpgrade}>
        <VersionChip />
        <VersionBanner />
      </VersionProvider>,
    );

  it('draws nothing outside the studio, or while nothing newer exists or it is skipped', async () => {
    studio();
    expect(screen.queryByRole('button')).toBeNull();
    cleanup();
    const none = fake({ news: null, now: null, check: 'on' });
    studio(none);
    await act(async () => {});
    expect(none.read).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button')).toBeNull();
    cleanup();
    studio(fake({ news: news({ skipped: true }), now: null, check: 'on' }));
    await act(async () => {});
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('opens What new from the chip: eight lines, then the rest counted; skip and upgrade', async () => {
    const skipped = { news: news({ skipped: true }), now: null, check: 'on' as const };
    const actions = fake({ news: news(), now: null, check: 'on' }, () => skipped);
    const onUpgrade = vi.fn();
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    studio(actions, onUpgrade);
    fireEvent.click(await screen.findByRole('button', { name: t('studio.version.chip.new') }));
    const sheet = screen.getByRole('dialog', {
      name: t('studio.version.news.title', { name: 'Studio', version: '0.8.53' }),
    });
    expect(within(sheet).getByText('Line 8')).toBeTruthy();
    expect(within(sheet).queryByText('Line 9')).toBeNull();
    expect(within(sheet).getByText(t('studio.version.news.more', { count: 5 }))).toBeTruthy();
    expect(within(sheet).getByText(t('studio.version.news.nothing'))).toBeTruthy();
    fireEvent.click(within(sheet).getByRole('button', { name: t('studio.version.news.notes') }));
    expect(open).toHaveBeenCalledWith(
      'https://github.com/o/r/blob/v0.8.53/CHANGELOG.md',
      '_blank',
      'noopener,noreferrer',
    );
    fireEvent.click(within(sheet).getByRole('button', { name: t('studio.version.news.upgrade') }));
    expect(onUpgrade).toHaveBeenCalledWith(
      t('studio.version.ask', { name: 'Studio', version: '0.8.53' }),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: t('studio.version.chip.new') }));
    fireEvent.click(screen.getByRole('button', { name: t('studio.version.news.skip') }));
    expect(actions.act).toHaveBeenCalledWith({ action: 'skip', version: '0.8.53' });
    await act(async () => {});
    expect(screen.queryByRole('button', { name: t('studio.version.chip.new') })).toBeNull();
  });

  it('a security release: a warning chip, the line under the top bar, and put off for a week', async () => {
    const actions = fake({
      news: news({ security: true, stepsFor: ['ai', 'payments'], changelogUrl: null }),
      now: null,
      check: 'on',
    });
    wrap(
      <StudioLook value={{ narrow: true }}>
        <VersionProvider actions={actions}>
          <VersionChip />
          <VersionBanner />
        </VersionProvider>
      </StudioLook>,
    );
    const chip = await screen.findByRole('button', { name: t('studio.version.chip.security') });
    // On a phone, the chip is its icon alone.
    expect(chip.textContent).toBe('');
    const banner = t('studio.version.home.security', { name: 'Studio', version: '0.8.53' });
    expect(screen.getByText(banner)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t('studio.version.home.open') }));
    const sheet = screen.getByRole('dialog');
    expect(within(sheet).getByText(t('studio.version.news.security'))).toBeTruthy();
    expect(
      within(sheet).queryByRole('button', { name: t('studio.version.news.notes') }),
    ).toBeNull();
    // Without the agent, Upgrade waits.
    const upgrade = within(sheet).getByRole('button', { name: t('studio.version.news.upgrade') });
    expect((upgrade as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(sheet).getByRole('button', { name: t('studio.version.news.week') }));
    expect(actions.act).toHaveBeenCalledWith({ action: 'skip', version: '0.8.53' });
  });

  it('says which features need steps, or steps for every product', async () => {
    studio(fake({ news: news({ stepsFor: ['every', 'payments'] }), now: null, check: 'on' }));
    fireEvent.click(await screen.findByRole('button', { name: t('studio.version.chip.new') }));
    expect(
      screen.getByText(
        t('studio.version.news.steps', { features: t('studio.version.feature.payments') }),
      ),
    ).toBeTruthy();
    cleanup();
    studio(fake({ news: news({ stepsFor: ['every'], behind: 0 }), now: null, check: 'on' }));
    fireEvent.click(await screen.findByRole('button', { name: t('studio.version.chip.new') }));
    expect(screen.getByText(t('studio.version.news.stepsEvery'))).toBeTruthy();
    expect(screen.getByText(t('studio.version.on', { current: '0.8.47' }))).toBeTruthy();
  });

  it('names the features from the catalog, and an unknown key as itself', async () => {
    studio(fake({ news: news({ stepsFor: ['ai', 'payments', 'kites'] }), now: null, check: 'on' }));
    fireEvent.click(await screen.findByRole('button', { name: t('studio.version.chip.new') }));
    const features = new Intl.ListFormat(locale, { type: 'conjunction' }).format([
      t('studio.version.feature.ai'),
      t('studio.version.feature.payments'),
      'kites',
    ]);
    expect(features).toMatch(
      locale === 'en' ? /^AI, payments,? and kites$/ : /^IA, pagos y kites$/,
    );
    expect(screen.getByText(t('studio.version.news.steps', { features }))).toBeTruthy();
  });

  it('after an upgrade, shows "Now in your studio" once', async () => {
    const now = { product: 'Studio', current: '0.8.53', lines: [line(1)] };
    const actions = fake({ news: null, now, check: 'on' });
    studio(actions);
    const sheet = await screen.findByRole('dialog', { name: t('studio.version.news.now.title') });
    expect(within(sheet).getByText('Line 1')).toBeTruthy();
    fireEvent.click(within(sheet).getByRole('button', { name: t('studio.version.news.now.done') }));
    expect(actions.act).toHaveBeenCalledWith({ action: 'seen' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Settings has the switch; APE_UPDATE_CHECK=0 shows it off and locked', async () => {
    const actions = fake({ news: null, now: null, check: 'on' });
    const settings = () => (
      <SettingsSheet level="review" product={product} onClose={() => {}} onLevel={() => {}} />
    );
    wrap(<VersionProvider actions={actions}>{settings()}</VersionProvider>);
    const toggle = await screen.findByRole('switch', { name: t('studio.version.check') });
    fireEvent.click(toggle);
    expect(actions.act).toHaveBeenCalledWith({ action: 'check', on: false });
    cleanup();
    wrap(
      <VersionProvider actions={fake({ news: null, now: null, check: 'locked' })}>
        {settings()}
      </VersionProvider>,
    );
    const locked = await screen.findByRole('switch', { name: t('studio.version.check') });
    expect((locked as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(t('studio.version.check.locked'))).toBeTruthy();
    cleanup();
    wrap(settings());
    expect(screen.queryByRole('switch', { name: t('studio.version.check') })).toBeNull();
  });
});

describe('the calls and the queue', () => {
  it('reads and acts through the studio server, and a wrong answer reads as nothing', async () => {
    const answer = { news: null, now: null, check: 'off' };
    const fetch = vi.fn(async () => new Response(JSON.stringify(answer)));
    const calls = versionActions(fetch as typeof globalThis.fetch, { 'x-ape-token': 'k' });
    expect(await calls.read()).toEqual(answer);
    expect(await calls.act({ action: 'seen' })).toEqual(answer);
    expect(fetch).toHaveBeenLastCalledWith('/api/version', {
      method: 'POST',
      headers: { 'x-ape-token': 'k', 'content-type': 'application/json' },
      body: '{"action":"seen"}',
    });
    // Under ten minutes old, the last answer stands; then the server is asked again.
    let now = 0;
    const timed = versionActions(fetch as typeof globalThis.fetch, {}, () => now);
    fetch.mockClear();
    await timed.read();
    now = 9 * 60_000;
    expect(await timed.read()).toEqual(answer);
    expect(fetch).toHaveBeenCalledOnce();
    now = 11 * 60_000;
    fetch.mockImplementationOnce(async () => new Response('{"news":5}'));
    expect(await timed.read()).toBeUndefined();
    fetch.mockImplementationOnce(async () => {
      throw new Error('offline');
    });
    const fresh = versionActions(fetch as typeof globalThis.fetch, {});
    expect(await fresh.read()).toBeUndefined();
  });

  it('Upgrade asks the agent now, or queues one turn while it works', async () => {
    const owner = {};
    const send = vi.fn(async () => true);
    const { result, rerender } = renderHook(
      ({ status }: { status: 'running' | 'idle' }) =>
        useTurnDraft('chat-1', status, send, { owner, turn: 't1', succeeded: true }),
      { initialProps: { status: 'running' as 'running' | 'idle' } },
    );
    act(() => result.current.composer.onChange('my words'));
    act(() => result.current.ask('Upgrade'));
    expect(send).not.toHaveBeenCalled();
    expect(result.current.composer).toMatchObject({ queued: true, value: 'Upgrade\n\nmy words' });
    await act(async () => rerender({ status: 'idle' }));
    expect(send).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledWith('Upgrade\n\nmy words');
    send.mockClear();
    send.mockResolvedValueOnce(false);
    act(() => result.current.composer.onChange('later'));
    await act(async () => result.current.ask('Upgrade'));
    expect(send).toHaveBeenCalledWith('Upgrade');
    // It did not go: the words wait in the box, beside what was typed.
    expect(result.current.composer.value).toBe('Upgrade\n\nlater');
  });
});
