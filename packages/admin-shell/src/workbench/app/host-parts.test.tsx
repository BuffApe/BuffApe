import type { StudioState, Viewer } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../i18n/index.ts';
import { Place } from '../studio/frame/Place.tsx';
import { studioCatalog } from '../studio/i18n/index.ts';
import type { StudioActions } from './actions.ts';
import { loadHostPart } from './host-part-loader.ts';
import { StudioHostParts } from './host-parts.tsx';
import { StudioRoot } from './mount.tsx';

vi.mock('./host-part-loader.ts', () => ({ loadHostPart: vi.fn() }));
vi.mock('./pages.tsx', () => ({
  StudioPages: ({ actions }: { actions: StudioActions }) => (
    <>
      <button type="button" onClick={() => actions.run('test')}>
        Run command
      </button>
      <Place id="agents.end" />
    </>
  ),
}));
const load = vi.mocked(loadHostPart);
const viewer: Viewer = { name: 'Rae', role: 'reviewer', rights: ['comment'] };
const state: StudioState = {
  viewer,
  product: { name: 'Example', branch: 'main' },
  agents: { file: null, found: [] },
  stack: { state: 'stopped', app: '', admin: '', api: '' },
  runs: {},
  seeds: [],
};
function View({
  facts = state,
  sources = { 'top.end': '/machine.js' },
  old = false,
  locale = 'en',
}: {
  facts?: StudioState;
  sources?: Record<string, string | undefined>;
  old?: boolean;
  locale?: string;
}) {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale });
  return (
    <I18nProvider translator={translator}>
      <StudioHostParts
        state={facts}
        page="agents"
        sources={sources}
        parts={
          old
            ? { 'top.end': [{ id: 'old', draw: (s) => <span>{s.product.name}</span> }] }
            : undefined
        }
      >
        <button type="button">Core control</button>
        <Place id="top.end" />
        <Place id="agents.end" />
        <Place id="top.below" />
        <Place id="setup.end" />
        <Place id="issues.top" />
      </StudioHostParts>
    </I18nProvider>
  );
}
afterEach(() => vi.resetAllMocks());

describe('the trusted host module adapter', () => {
  it('passes only the validated viewer and keeps unchanged polls mounted alongside old React parts', async () => {
    const cleanup = vi.fn();
    const mount = vi.fn(() => cleanup);
    load.mockResolvedValue({ mount });
    const ui = render(
      <View
        facts={{ ...state, viewer: { ...viewer, own: false, private: 'not passed' } as Viewer }}
        old
      />,
    );
    await waitFor(() => expect(mount).toHaveBeenCalledTimes(1));
    expect(mount.mock.calls[0]).toEqual([expect.any(HTMLElement), { ...viewer, own: false }]);
    expect(screen.getByText('Example')).toBeTruthy();
    ui.rerender(
      <View
        facts={{
          ...state,
          viewer: { ...viewer, own: false },
          product: { ...state.product, branch: 'new' },
        }}
        old
      />,
    );
    expect(load).toHaveBeenCalledTimes(1);
    expect(cleanup).not.toHaveBeenCalled();
    ui.unmount();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });
  it.each([{}, { 'top.end': '//foreign.test/a' }, { page: '/a.js' }])(
    'does not load absent or invalid sources: %j',
    (sources) => {
      render(<View sources={sources} />);
      expect(load).not.toHaveBeenCalled();
      expect(document.querySelector('[data-host-part]')).toBeNull();
    },
  );
  it('does not load without a valid viewer', () => {
    render(<View facts={{ ...state, viewer: undefined }} />);
    expect(load).not.toHaveBeenCalled();
  });
  it('discards late imports for old identities, cleans up on rights changes and sign-out', async () => {
    let resolve!: (value: { mount: () => void }) => void;
    const late = vi.fn();
    const clean = vi.fn();
    const mount = vi.fn(() => clean);
    load
      .mockReturnValueOnce(
        new Promise((done) => {
          resolve = done;
        }),
      )
      .mockResolvedValue({ mount });
    const ui = render(<View />);
    ui.rerender(
      <View facts={{ ...state, viewer: { ...viewer, email: 'new@example.test', rights: [] } }} />,
    );
    await waitFor(() => expect(mount).toHaveBeenCalledTimes(1));
    await act(async () => resolve({ mount: late }));
    expect(late).not.toHaveBeenCalled();
    ui.rerender(<View facts={{ ...state, viewer: undefined }} />);
    expect(clean).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-host-part]')).toBeNull();
  });
  it('cleans up when a source changes or is removed, even if cleanup throws', async () => {
    const clean = vi.fn(() => {
      throw new Error('broken host');
    });
    const mount = vi.fn((element: HTMLElement) => {
      element.textContent = 'Mounted';
      return clean;
    });
    load.mockResolvedValue({ mount });
    const ui = render(<View />);
    await screen.findByText('Mounted');
    ui.rerender(<View sources={{ 'top.end': '/new.js' }} />);
    await waitFor(() => expect(mount).toHaveBeenCalledTimes(2));
    expect(clean).toHaveBeenCalledTimes(1);
    ui.rerender(<View sources={{}} />);
    expect(clean).toHaveBeenCalledTimes(2);
  });
  it.each(['import', 'mount'])(
    'contains an %s failure while independent parts and core controls remain',
    async (failure) => {
      load.mockImplementation(async (url) => {
        if (url === '/bad.js' && failure === 'import') throw new Error('load failed');
        return {
          mount: (element) => {
            element.textContent = url;
            if (url === '/bad.js') throw new Error('mount failed');
          },
        };
      });
      render(<View sources={{ 'top.end': '/bad.js', 'agents.end': '/good.js' }} />);
      expect(
        await screen.findByText('Machine could not load. You can keep using the studio.'),
      ).toBeTruthy();
      expect(screen.getByText('/good.js')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Core control' })).toBeTruthy();
    },
  );
  it.each(['en', 'es'])('names two failures inside their own cards in %s', async (locale) => {
    load.mockImplementation(async (source) => {
      if (source !== '/good.js') throw new Error(`Private failure at ${source}`);
      return {
        mount: (element) => {
          element.textContent = 'Working agents';
        },
      };
    });
    render(
      <View
        locale={locale}
        sources={{
          'top.end': '/private-machine.js',
          'top.below': '/private-usage.js',
          'agents.end': '/good.js',
        }}
      />,
    );
    const names = locale === 'en' ? ['Machine', 'Usage'] : ['Máquina', 'Uso'];
    for (const [index, place] of ['top.end', 'top.below'].entries()) {
      const name = names[index] as string;
      const notice = await screen.findByText(
        locale === 'en'
          ? `${name} could not load. You can keep using the studio.`
          : `No se pudo cargar ${name}. Puedes seguir usando el estudio.`,
      );
      const card = notice.closest('section');
      expect(card).not.toBeNull();
      expect(within(card as HTMLElement).getByRole('heading', { name })).toBeTruthy();
      expect(within(card as HTMLElement).getAllByRole('status')).toEqual([notice]);
      expect(card?.closest('[data-studio-place]')?.getAttribute('data-studio-place')).toBe(place);
      expect(card?.textContent).not.toContain(names[1 - index]);
    }
    expect(screen.getAllByRole('status')).toHaveLength(2);
    expect(screen.getByText('Working agents').closest('section')).toBeNull();
    expect(document.body.textContent).not.toMatch(/private-|Private failure|module:/);
    fireEvent.click(screen.getByRole('button', { name: 'Core control' }));
    expect(screen.getByRole('button', { name: 'Core control' })).toBeTruthy();
  });
  it.each([
    ['en', 'Setup', 'Issues'],
    ['es', 'Preparación', 'Problemas'],
  ])(
    'names a failed Setup and Issues module in %s, not by its key',
    async (locale, setup, issues) => {
      load.mockRejectedValue(new Error('load failed'));
      render(<View locale={locale} sources={{ 'setup.end': '/s.js', 'issues.top': '/i.js' }} />);
      for (const [place, name] of [
        ['setup.end', setup],
        ['issues.top', issues],
      ] as const) {
        const heading = await screen.findByRole('heading', { name });
        expect(heading.closest('[data-studio-place]')?.getAttribute('data-studio-place')).toBe(
          place,
        );
      }
      expect(document.body.textContent).not.toContain('host.place.');
    },
  );
  it.each([401, 403, 500])('unmounts after a failed authenticated poll (%i)', async (status) => {
    const cleanup = vi.fn();
    const mount = vi.fn(() => cleanup);
    load.mockResolvedValue({ mount });
    let refused = false;
    const fetch = vi.fn(
      async () => new Response(JSON.stringify(state), { status: refused ? status : 200 }),
    );
    const ui = render(
      <StudioRoot
        token=""
        hostParts={{ 'top.end': '/a.js' }}
        fetch={fetch as typeof globalThis.fetch}
        every={20}
      />,
    );
    await waitFor(() => expect(mount).toHaveBeenCalledTimes(1));
    refused = true;
    await waitFor(() => expect(cleanup).toHaveBeenCalledTimes(1));
    ui.unmount();
  });
});

it('cleans up immediately when the session token changes, before its authenticated read completes', async () => {
  const cleanup = vi.fn();
  const mount = vi.fn((_element: HTMLElement, _viewer: Viewer) => cleanup);
  load.mockResolvedValue({ mount });
  let complete!: (value: Response) => void;
  const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
    if (new Headers(init?.headers).get('x-ape-token') === 'next-session')
      return new Promise<Response>((done) => {
        complete = done;
      });
    return new Response(JSON.stringify(state));
  });
  const ui = render(
    <StudioRoot
      token="first-session"
      hostParts={{ 'top.end': '/a.js' }}
      fetch={fetch as typeof globalThis.fetch}
      every={10_000}
    />,
  );
  await waitFor(() => expect(mount).toHaveBeenCalledTimes(1));
  ui.rerender(
    <StudioRoot
      token="next-session"
      hostParts={{ 'top.end': '/a.js' }}
      fetch={fetch as typeof globalThis.fetch}
      every={10_000}
    />,
  );
  expect(cleanup).toHaveBeenCalledTimes(1);
  await act(async () =>
    complete(new Response(JSON.stringify({ ...state, viewer: { ...viewer, name: 'Next' } }))),
  );
  await waitFor(() => expect(mount).toHaveBeenCalledTimes(2));
  expect(mount.mock.calls[1]?.[1]).toEqual({ ...viewer, name: 'Next' });
  ui.unmount();
});

it('never revives an old viewer when an earlier poll resolves after sign-out', async () => {
  vi.useFakeTimers();
  const cleanup = vi.fn();
  const mount = vi.fn(() => cleanup);
  load.mockResolvedValue({ mount });
  let complete!: (value: Response) => void;
  let reads = 0;
  const fetch = vi.fn(async () => {
    if (++reads === 1) return new Response(JSON.stringify(state));
    if (reads === 2)
      return new Promise<Response>((done) => {
        complete = done;
      });
    return new Response('{}', { status: 401 });
  });
  const ui = render(
    <StudioRoot
      token=""
      hostParts={{ 'top.end': '/a.js' }}
      fetch={fetch as typeof globalThis.fetch}
      every={30}
    />,
  );
  try {
    await act(async () => vi.advanceTimersByTimeAsync(0));
    expect(mount).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(30));
    expect(reads).toBe(2);
    // Timeout withdraws the viewer, but the next request still waits for this reader to settle.
    await act(async () => vi.advanceTimersByTimeAsync(10_060));
    expect(reads).toBe(2);
    expect(cleanup).toHaveBeenCalledTimes(1);
    await act(async () => complete(new Response(JSON.stringify(state))));
    expect(mount).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(60));
    expect(reads).toBe(3);
    expect(mount).toHaveBeenCalledTimes(1);
  } finally {
    ui.unmount();
    vi.useRealTimers();
  }
});

it.each([400, 403, 500, 'network', 'local-token'])(
  'keeps all three modules and the TopBar mounted after a failed POST (%s) and a good poll',
  async (failure) => {
    const cleanup = vi.fn();
    const mount = vi.fn((element: HTMLElement) => {
      element.textContent = 'Host content';
      return cleanup;
    });
    load.mockResolvedValue({ mount });
    let reads = 0;
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== 'POST')
        return new Response(
          JSON.stringify({
            ...state,
            product: { ...state.product, branch: ++reads > 1 ? 'after-poll' : 'main' },
          }),
        );
      if (failure === 'network') throw new Error('offline');
      return new Response(
        JSON.stringify(
          failure === 'local-token'
            ? { reason: 'local-token', error: 'Expired' }
            : { error: 'Command failed' },
        ),
        { status: typeof failure === 'number' ? failure : 403 },
      );
    });
    const props = {
      token: '',
      fetch: fetch as typeof globalThis.fetch,
      hostParts: { 'top.end': '/a.js', 'agents.end': '/b.js', 'top.below': '/c.js' },
    };
    const ui = render(<StudioRoot {...props} every={60_000} />);
    await waitFor(() => expect(mount).toHaveBeenCalledTimes(3));
    const topControl = screen.getByRole('button', { name: /mode/ });
    const contents = screen.getAllByText('Host content');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Run command' })));
    expect(fetch).toHaveBeenCalledWith('/api/run', expect.objectContaining({ method: 'POST' }));
    expect(cleanup).not.toHaveBeenCalled();
    expect(mount).toHaveBeenCalledTimes(3);
    expect(screen.getByRole('button', { name: /mode/ })).toBe(topControl);
    expect(screen.getAllByText('Host content')).toEqual(contents);
    // A shorter interval schedules the next real state read, without waiting a minute.
    ui.rerender(<StudioRoot {...props} every={20} />);
    await screen.findByText('after-poll');
    expect(cleanup).not.toHaveBeenCalled();
    expect(mount).toHaveBeenCalledTimes(3);
    expect(screen.getByRole('button', { name: /mode/ })).toBe(topControl);
    ui.unmount();
    expect(cleanup).toHaveBeenCalledTimes(3);
  },
);
