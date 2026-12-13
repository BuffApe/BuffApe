import type { StudioState } from '@buffcore/contracts/workbench';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { frameProps } from './frame.ts';
import { mountStudio, StudioRoot } from './mount.tsx';

const state: StudioState = {
  product: { name: 'Local product', branch: 'br28a/studio-served' },
  agents: { file: { default: 'codex', work: {}, level: 'guide' }, found: [] },
  stack: {
    state: 'stopped',
    app: 'http://localhost:7702',
    admin: 'http://localhost:7701',
    api: 'http://localhost:7700',
  },
  runs: {},
  seeds: ['minimal'],
  versions: [],
};

function fakeApi(initial = structuredClone(state)) {
  const data = initial;
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      const body = JSON.parse(String(init.body));
      if (url === '/api/level' && data.agents.file) data.agents.file.level = body.level;
      if (url === '/api/stack') data.stack.state = body.action === 'start' ? 'running' : 'stopped';
      return new Response('{"ok":true}', { status: 202 });
    }
    // Like the real server: the saved and in-effect levels come with the state.
    const level = data.agents.file?.level;
    return new Response(JSON.stringify({ ...data, committedLevel: level, effectiveLevel: level }));
  });
  return { fetch, data };
}

/** This computer's pages (Agents, Test devices, Dev server) are reached from the settings gear. */
function goComputer(name: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.documentElement.removeAttribute('data-mode');
});

describe('the served studio', () => {
  it('reads the reviewer’s public facts with absent private fields as empty', async () => {
    const fetch = vi.fn(
      async (_url: string) =>
        new Response(
          JSON.stringify({
            product: state.product,
            viewer: { name: 'Reviewer', role: 'reviewer', rights: ['comment'] },
            contained: true,
            versions: [],
          }),
        ),
    );
    render(<StudioRoot token="review" fetch={fetch as typeof globalThis.fetch} />);
    expect(await screen.findByText('Local product')).toBeTruthy();
    goComputer('Agents');
    expect(screen.getByRole('heading', { name: 'Agents' })).toBeTruthy();
    goComputer('Dev server');
    expect(screen.getByRole('heading', { name: 'Dev server' })).toBeTruthy();
    expect(screen.queryByText(/All running/)).toBeNull();
    expect(fetch.mock.calls.every(([url]) => url === '/api/studio')).toBe(true);
  });

  it('polls idle studio facts every five seconds with the token and stops on unmount', async () => {
    vi.useFakeTimers();
    const { fetch, data } = fakeApi();
    const el = document.createElement('div');
    document.body.append(el);
    let unmount = () => {};
    await act(async () => {
      unmount = mountStudio(el, { token: 'local', fetch: fetch as typeof globalThis.fetch });
    });
    // The version notice reads on its own clock (C3); the studio's facts are counted here.
    const reads = () => fetch.mock.calls.filter(([url]) => url === '/api/studio').length;
    expect(reads()).toBe(1);
    expect(fetch).toHaveBeenCalledWith(
      '/api/studio',
      expect.objectContaining({ headers: expect.objectContaining({ 'x-ape-token': 'local' }) }),
    );
    data.product.branch = 'changed-branch';
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(screen.getByText('changed-branch')).toBeTruthy();
    expect(reads()).toBe(2);
    await act(async () => unmount());
    await vi.advanceTimersByTimeAsync(2000);
    expect(reads()).toBe(2);
    el.remove();
  });

  it('navigates the rail and sends levels, stack actions, migrations and seeds by their existing ids', async () => {
    const { fetch } = fakeApi();
    render(<StudioRoot token="local" fetch={fetch as typeof globalThis.fetch} />);
    await screen.findByText('Local product');
    fireEvent.click(screen.getByRole('button', { name: /Plan/ }));
    expect(screen.getByRole('heading', { name: 'Plan' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Development level: / }));
    fireEvent.click(screen.getByRole('button', { name: 'Lead' }));
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        '/api/level',
        expect.objectContaining({ body: '{"level":"lead"}' }),
      ),
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Lead' }).getAttribute('aria-pressed')).toBe(
        'true',
      ),
    );
    // The menu closes once the save is in; Escape closes it either way.
    const menu = screen.queryByRole('dialog');
    if (menu) fireEvent.keyDown(menu, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    goComputer('Dev server');
    expect(screen.getByRole('heading', { name: 'Dev server' })).toBeTruthy();
    expect(screen.getByText('Unknown')).toBeTruthy();
    expect(screen.queryByText(/All running/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        '/api/stack',
        expect.objectContaining({ body: '{"action":"start"}' }),
      ),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Stop' }));
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        '/api/stack',
        expect.objectContaining({ body: '{"action":"stop"}' }),
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    fireEvent.click(screen.getByRole('button', { name: 'Load' }));
    for (const id of ['migrate', 'seed:minimal'])
      expect(fetch).toHaveBeenCalledWith(
        '/api/run',
        expect.objectContaining({ body: JSON.stringify({ id }) }),
      );
    for (const [, init] of fetch.mock.calls)
      expect(new Headers(init?.headers).get('x-ape-token')).toBe('local');
  });

  it('shows the real mode and toggles both the control and the page', async () => {
    document.documentElement.setAttribute('data-mode', 'dark');
    render(<StudioRoot token="t" fetch={fakeApi().fetch as typeof globalThis.fetch} />);
    const control = await screen.findByRole('button', { name: 'Dark mode' });
    expect(control.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(control);
    expect(control.getAttribute('aria-pressed')).toBe('false');
    expect(document.documentElement.getAttribute('data-mode')).toBe('light');
    fireEvent.click(control);
    expect(document.documentElement.getAttribute('data-mode')).toBe('dark');
  });

  it.each([1024, 375])(
    'keeps the agent reachable at %i px, with only tabs inside tablists',
    async (width) => {
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
      vi.stubGlobal(
        'ResizeObserver',
        class {
          observe() {}
          disconnect() {}
        },
      );
      const { container } = render(
        <StudioRoot token="t" fetch={fakeApi().fetch as typeof globalThis.fetch} />,
      );
      await screen.findByText('Local product');
      await waitFor(() =>
        expect(container.querySelector('[data-layout]')?.getAttribute('data-layout')).toBe(
          width === 375 ? 'narrow' : 'mid',
        ),
      );
      if (width === 375) {
        fireEvent.click(screen.getByRole('tab', { name: 'Agent' }));
        for (const list of screen.getAllByRole('tablist')) {
          expect(within(list).queryAllByRole('button')).toHaveLength(0);
          expect(within(list).getAllByRole('tab').length).toBeGreaterThan(0);
        }
      }
      expect(screen.getByRole('complementary', { name: 'Your agent' })).toBeTruthy();
    },
  );

  it('explains a refused initial read', async () => {
    const fetch = vi.fn(async () => new Response('{}', { status: 403 }));
    render(<StudioRoot token="t" fetch={fetch as typeof globalThis.fetch} />);
    expect(await screen.findByText(/usually because pnpm ape ui restarted/)).toBeTruthy();
  });

  it('shows the outage at once when the first read is a server error', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn(async () => Response.json({}, { status: 500 }));
    render(<StudioRoot token="t" fetch={fetch} />);
    await act(async () => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByText(/the studio isn't answering/i)).toBeTruthy();
    expect(screen.queryByText('Loading…')).toBeNull();
  });

  it('explains a 403 whose body is not JSON as a refusal, not an outage', async () => {
    const fetch = vi.fn(async () => new Response('Forbidden', { status: 403 }));
    render(<StudioRoot token="t" fetch={fetch as typeof globalThis.fetch} />);
    expect(await screen.findByText(/usually because pnpm ape ui restarted/)).toBeTruthy();
    expect(screen.queryByText(/isn't answering/)).toBeNull();
  });

  it('rejects malformed facts rather than drawing a healthy stack', async () => {
    const fetch = vi.fn(async () => new Response('{"stack":{"state":"running"}}'));
    render(<StudioRoot token="t" fetch={fetch as typeof globalThis.fetch} />);
    expect(await screen.findByText(/isn't answering/)).toBeTruthy();
    expect(screen.queryByText('Running')).toBeNull();
  });

  it('maps absent settings and the persisted level without mutating facts', () => {
    const ui = {
      page: 'dev' as const,
      dark: false,
      panelOpen: true,
      onGo: vi.fn(),
      onDark: vi.fn(),
      onPanel: vi.fn(),
      actions: { run: vi.fn(), stack: vi.fn(), level: vi.fn() },
      t: (key: string) => key,
    };
    const data = structuredClone(state);
    data.agents.file = null;
    expect(frameProps(data, ui).level).toBe('guide');
    expect(data.agents.file).toBeNull();
    data.agents.file = { default: 'codex', work: {}, level: 'lead' };
    expect(frameProps(data, ui).level).toBe('lead');
  });
});
