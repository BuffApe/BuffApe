import type { UsageReply } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import type { TurnControls } from '../frame/panelControls.ts';
import { StuckTurn } from '../frame/StuckTurn.tsx';
import { studioCatalog } from '../i18n/index.ts';
import { PrototypeAppFrame } from '../loop/PrototypeAppFrame.tsx';
import { PrototypeSnapshot } from '../loop/PrototypeSnapshot.tsx';
import { UsageProvider } from './UsageProvider.tsx';
import { UsageRow } from './UsageRow.tsx';
import { INSTALL_KEY, studioEvent } from './usage-api.ts';
import { VersionChip } from './VersionChip.tsx';
import { VersionProvider } from './VersionProvider.tsx';

const INSTALL = { id: '00000000-0000-4000-8000-000000000001', since: '2026-12-01T00:00:00.000Z' };
const REPLY: UsageReply = {
  answer: null,
  sharing: false,
  off: [],
  log: [],
  sent: 0,
  queued: 0,
  ask: true,
  sample: [{ name: 'studio_opened', at: '2026-12-12T10:00:00.000Z', props: { surface: 'studio' } }],
  eventsUrl: 'https://example.test/blob/v1.0.0/docs/EVENTS_LIST.md',
};

/** A fake studio server: it keeps the reply and records each call's path and body. */
function server(start: Partial<UsageReply> = {}, forget = 202) {
  let reply = { ...REPLY, ...start };
  const calls: { path: string; body?: unknown }[] = [];
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ path, body });
    if (path === '/api/usage/install') return Response.json({ install: INSTALL, merged: false });
    if (path === '/api/usage/log') return Response.json([{ name: 'x' }]);
    if (path === '/api/usage/event') return Response.json({}, { status: 202 });
    if (body?.action === 'forget' && forget !== 202) return Response.json({}, { status: forget });
    if (body?.action === 'on') reply = { ...reply, answer: 'on', sharing: true, ask: false };
    if (body?.action === 'off') reply = { ...reply, answer: 'off', sharing: false, ask: false };
    if (body?.action === 'later') reply = { ...reply, ask: false };
    if (body?.action === 'reset' || body?.action === 'forget')
      return Response.json({ ...reply, install: INSTALL });
    return Response.json(reply);
  });
  const events = () => calls.filter((call) => call.path === '/api/usage/event').map((c) => c.body);
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls, events };
}

const wrap = (children: ReactNode) => (
  <I18nProvider translator={createI18n({ catalogs: [studioCatalog], locale: 'en' })}>
    {children}
  </I18nProvider>
);

function show(fetch?: typeof globalThis.fetch, page: 'brief' | 'plan' = 'brief') {
  return render(
    wrap(
      <UsageProvider link={fetch ? { token: 't', fetch } : undefined} page={page}>
        <UsageRow />
      </UsageProvider>,
    ),
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('the usage ask', () => {
  it('draws, asks and sends nothing without the local studio', () => {
    const { container } = show();
    studioEvent('place_opened', { place: 'brief' });
    expect(container.innerHTML).toBe('');
  });

  it("settles the page's copy of the install ID, then shows the server's sample", async () => {
    localStorage.setItem(INSTALL_KEY, JSON.stringify({ ...INSTALL, id: 'not-an-id' }));
    const fake = server();
    show(fake.fetch);
    expect(await screen.findByText('studio_opened')).toBeTruthy();
    expect(fake.calls[0]).toEqual({ path: '/api/usage/install', body: null });
    expect(JSON.parse(localStorage.getItem(INSTALL_KEY) ?? '')).toEqual(INSTALL);
    expect(screen.getByRole('link', { name: 'The list of events' }).getAttribute('href')).toBe(
      REPLY.eventsUrl,
    );
  });

  it('"Not now" puts it off on the server and closes it', async () => {
    const fake = server();
    show(fake.fetch);
    fireEvent.click(await screen.findByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(screen.queryByText('studio_opened')).toBeNull());
    expect(fake.calls.at(-1)?.body).toEqual({ action: 'later' });
  });

  it('"Share usage" turns it on; then places are sent, never before', async () => {
    const fake = server();
    const view = show(fake.fetch);
    await screen.findByText('studio_opened');
    expect(fake.events()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Share usage' }));
    await waitFor(() =>
      expect(fake.events()).toEqual([{ name: 'place_opened', props: { place: 'brief' } }]),
    );
    view.rerender(
      wrap(
        <UsageProvider link={{ token: 't', fetch: fake.fetch }} page="plan">
          <UsageRow />
        </UsageProvider>,
      ),
    );
    await waitFor(() =>
      expect(fake.events()).toContainEqual({ name: 'place_opened', props: { place: 'plan' } }),
    );
  });
});

describe('Usage data', () => {
  const entry = (state: 'queued' | 'sent' | 'dropped', name: string) => ({
    name,
    at: '2026-12-12T10:00:00.000Z',
    props: { surface: 'studio' as const },
    state,
  });

  it('shows the log and why nothing is sent, and its acts reach the server', async () => {
    const log = [entry('sent', 'a_sent'), entry('queued', 'b_waiting'), entry('dropped', 'c_not')];
    const fake = server({ ask: false, answer: 'on', off: ['CI'], log });
    show(fake.fetch);
    fireEvent.click(await screen.findByRole('button', { name: 'Usage data' }));
    expect(await screen.findByText('a_sent')).toBeTruthy();
    expect(screen.getByText('Nothing is sent while CI is set on this computer.')).toBeTruthy();
    expect(screen.getByText('Sent')).toBeTruthy();
    expect(screen.getByText('Not sent yet')).toBeTruthy();
    expect(screen.getByText('Not sent')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
    await screen.findByRole('button', { name: 'Turn on' });
    fireEvent.click(screen.getByRole('button', { name: 'Reset ID' }));
    expect(await screen.findByText(/A new install ID is in use/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete what was sent' }));
    expect(await screen.findByText(/What was sent under this install ID is deleted/)).toBeTruthy();
    const url = vi.fn(() => 'blob:usage');
    Object.assign(URL, { createObjectURL: url, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(fake.calls.map((call) => call.body).filter(Boolean)).toEqual([
      { action: 'off' },
      { action: 'reset' },
      { action: 'forget' },
    ]);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
  });

  it('says honestly when the home was not reached and nothing was deleted', async () => {
    const fake = server({ ask: false, answer: 'on', sharing: true }, 502);
    show(fake.fetch);
    fireEvent.click(await screen.findByRole('button', { name: 'Usage data' }));
    expect(await screen.findByText('No events yet.')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete what was sent' }));
    expect(await screen.findByText(/nothing was deleted/)).toBeTruthy();
  });

  it('lists the log on a phone', async () => {
    vi.stubGlobal('matchMedia', (media: string) => ({
      matches: true,
      media,
      addEventListener() {},
      removeEventListener() {},
    }));
    const fake = server({ ask: false, log: [entry('sent', 'on_phone')] });
    show(fake.fetch);
    fireEvent.click(await screen.findByRole('button', { name: 'Usage data' }));
    expect(await screen.findByText('on_phone')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('a server that fails or is away', () => {
  it('shows nothing when it is away, and a refused act or export changes nothing', async () => {
    const away = vi.fn(async () => {
      throw new Error('away');
    });
    show(away as never);
    await act(async () => {});
    fireEvent.click(screen.getByRole('button', { name: 'Usage data' }));
    await act(async () => {});
    expect(screen.queryByRole('dialog')).toBeNull();
    cleanup();
    const good = server({ ask: false, answer: 'on', sharing: true });
    let failing = false;
    const fetch = vi.fn(async (path: string, init?: RequestInit) => {
      if (path === '/api/usage/event') throw new Error('away');
      if (failing || path === '/api/usage/install') return new Response('{}', { status: 500 });
      return good.fetch(path, init);
    });
    show(fetch as never);
    fireEvent.click(await screen.findByRole('button', { name: 'Usage data' }));
    await screen.findByRole('button', { name: 'Turn off' });
    expect(localStorage.getItem(INSTALL_KEY)).toBeNull();
    failing = true;
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click');
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
    await act(async () => {});
    expect(click).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Turn off' })).toBeTruthy();
  });
});

describe('Export', () => {
  it('revokes the file URL on the next tick, never right after the click', async () => {
    const fake = server({ ask: false });
    show(fake.fetch);
    fireEvent.click(await screen.findByRole('button', { name: 'Usage data' }));
    await screen.findByRole('button', { name: 'Export' });
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:usage'), revokeObjectURL: revoke });
    let clicked = false;
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
      clicked = true;
      // Synchronously after the click, the URL is still live.
      expect(revoke).not.toHaveBeenCalled();
    });
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Export' }));
      for (let i = 0; i < 20 && !clicked; i++) await act(async () => {});
      expect(clicked).toBe(true);
      expect(revoke).not.toHaveBeenCalled();
      vi.runAllTimers();
      expect(revoke).toHaveBeenCalledWith('blob:usage');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the studio's events, from the real pieces", () => {
  /** Sharing on, so the provider's sender posts each event; the pieces render inside it. */
  async function sharing(children: ReactNode) {
    const fake = server({ ask: false, answer: 'on', sharing: true });
    const link = { token: 't', fetch: fake.fetch };
    const tree = (inside?: ReactNode) => (
      <LoopLocale locale="en">
        <UsageProvider link={link} page="brief">
          {inside}
        </UsageProvider>
      </LoopLocale>
    );
    // The studio's provider is up and sharing before a piece shows, as in the app.
    const view = render(tree());
    await waitFor(() => expect(fake.events()).toHaveLength(1));
    view.rerender(tree(children));
    return {
      fake,
      rerender: (inside: ReactNode) => view.rerender(tree(inside)),
      later: () => fake.events().slice(1),
    };
  }

  it('a stuck turn: error_shown agent/timeout', async () => {
    const turn = { stopping: false, onWait: () => {} } as unknown as TurnControls;
    const { later } = await sharing(
      <ul>
        <StuckTurn agent="Agent" turn={turn} />
      </ul>,
    );
    await waitFor(() =>
      expect(later()).toEqual([{ name: 'error_shown', props: { area: 'agent', code: 'timeout' } }]),
    );
  });

  it("an app that won't start: error_shown preview/failed, once while it shows", async () => {
    const frame = (failure?: 'stopped') => (
      <PrototypeAppFrame
        frame={{ current: null }}
        url="http://localhost:1/"
        href="http://localhost:1/"
        product="Notes"
        ready={false}
        failure={failure}
      />
    );
    const { rerender, later } = await sharing(frame('stopped'));
    await waitFor(() =>
      expect(later()).toEqual([
        { name: 'error_shown', props: { area: 'preview', code: 'failed' } },
      ]),
    );
    rerender(frame('stopped'));
    await act(async () => {});
    expect(later()).toHaveLength(1);
    // It hides when the app starts, and shows (and is sent) again when it stops again.
    rerender(frame());
    await act(async () => {});
    expect(later()).toHaveLength(1);
    rerender(frame('stopped'));
    await waitFor(() => expect(later()).toHaveLength(2));
    expect(later()[1]).toEqual({ name: 'error_shown', props: { area: 'preview', code: 'failed' } });
  });

  it('a failed prototype check: error_shown prototype/check_failed', async () => {
    const source = { change: 'C-001', checkout: 'a/b', commit: 'a'.repeat(40), dirty: false };
    const { later } = await sharing(
      <PrototypeSnapshot
        pending={false}
        record={{ busy: false, recorded: false }}
        onSave={() => {}}
        onStart={() => {}}
        onStop={() => {}}
        onRecord={() => {}}
        reply={{ status: 'failed', source, output: 'x' }}
      />,
    );
    await waitFor(() =>
      expect(later()).toEqual([
        { name: 'error_shown', props: { area: 'prototype', code: 'check_failed' } },
      ]),
    );
  });

  it("the version notice's chip, skip and upgrade: update_notice opened, skipped, upgrade_started", async () => {
    const news = {
      product: 'Studio',
      current: '0.8.47',
      latest: '0.8.53',
      behind: 6,
      security: false,
      lines: [{ kind: 'new' as const, text: 'Line' }],
      stepsFor: [],
      skipped: false,
      changelogUrl: null,
    };
    const answer = { news, now: null, check: 'on' as const };
    const actions = { read: vi.fn(async () => answer), act: vi.fn(async () => answer) };
    const { later } = await sharing(
      <VersionProvider actions={actions} onUpgrade={() => {}}>
        <VersionChip />
      </VersionProvider>,
    );
    const chip = await screen.findByRole('button', { name: 'New version' });
    fireEvent.click(chip);
    fireEvent.click(screen.getByRole('button', { name: /^Upgrade/ }));
    fireEvent.click(chip);
    fireEvent.click(screen.getByRole('button', { name: /^Skip/ }));
    const notice = (action: string) => ({
      name: 'update_notice',
      props: { action, from: '0.8.47', to: '0.8.53' },
    });
    await waitFor(() =>
      expect(later()).toEqual([
        notice('opened'),
        notice('upgrade_started'),
        notice('opened'),
        notice('skipped'),
      ]),
    );
  });
});
