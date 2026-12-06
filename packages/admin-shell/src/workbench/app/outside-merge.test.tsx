// @vitest-environment jsdom
import { type OutsideState, type Viewer, workbenchApi } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { studioCatalog } from '../studio/i18n/index.ts';
import { canMergeOutside, useOutsideMerge } from './outside-merge.ts';
import { useOutside } from './useOutside.ts';

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
const builder: Viewer = { name: 'Builder', role: 'builder', rights: ['read:runs', 'build'] };
const reader: Viewer = { name: 'Reader', role: 'reader', rights: ['read:runs'] };

function wrapper(locale: string) {
  const translator = createI18n({ catalogs: [studioCatalog], locale });
  return ({ children }: { children: ReactNode }) => (
    <I18nProvider translator={translator}>{children}</I18nProvider>
  );
}

async function merged(fetch: Fetch, locale = 'en') {
  const hook = renderHook(() => useOutsideMerge('test-token', fetch), {
    wrapper: wrapper(locale),
  });
  await act(() => hook.result.current.merge('PR-7'));
  return hook.result.current;
}

it('shows Merge only when the host registered act and the viewer may build', () => {
  const merges: OutsideState = { changes: { source: 'Review' }, merges: true };
  expect(canMergeOutside({ outside: merges, viewer: builder })).toBe(true);
  expect(canMergeOutside({ outside: merges, viewer: { ...builder, rights: 'all' } })).toBe(true);
  expect(canMergeOutside({ outside: merges, viewer: reader })).toBe(false);
  expect(canMergeOutside({ outside: { changes: { source: 'Review' } }, viewer: builder })).toBe(
    false,
  );
  expect(canMergeOutside(null)).toBe(false);
});

it('posts the change once and shows the host answer in the page language', async () => {
  const fetch = vi.fn<Fetch>(async () =>
    Response.json({ status: 'merged', receipt: 'PR 7 merged' }),
  );
  const done = await merged(fetch);
  expect(fetch).toHaveBeenCalledTimes(1);
  const [url, init] = fetch.mock.calls[0] ?? [];
  expect(url).toBe(workbenchApi.outsideMerge);
  expect(init?.method).toBe('POST');
  expect(JSON.parse(String(init?.body))).toEqual({ change: 'PR-7' });
  expect(init?.headers).toMatchObject({ [workbenchApi.tokenHeader]: 'test-token' });
  expect(done.notice).toEqual({
    change: 'PR-7',
    text: 'The host merged this change: PR 7 merged',
    ok: true,
  });
  expect(done.epoch).toBe(1);
  const spanish = await merged(
    vi.fn<Fetch>(async () => Response.json({ status: 'pending' }, { status: 202 })),
    'es',
  );
  expect(spanish.notice?.text).toBe('Esperando a que el anfitrión fusione este cambio.');
});

it.each<[string, Fetch, string]>([
  [
    'refused',
    async () => Response.json({ status: 'refused', code: 'checks_failed' }, { status: 409 }),
    'The host did not merge this change. Reason: checks_failed.',
  ],
  [
    'timeout',
    async () => Response.json({ status: 'timeout' }, { status: 409 }),
    'The host did not answer in time. Check the change before merging again.',
  ],
  [
    'error',
    async () => Response.json({ status: 'error' }, { status: 409 }),
    'The host merge could not be confirmed. Check the change before merging again.',
  ],
  [
    'busy',
    async () => Response.json({ status: 'busy' }, { status: 409 }),
    'Another merge is running. Merge again once it ends.',
  ],
  [
    'offline',
    async () => {
      throw new TypeError('Failed to fetch');
    },
    'The merge did not reach the studio, or its answer did not come back. Check the change before merging again.',
  ],
  [
    'a server error',
    async () => Response.json({ status: 'merged' }, { status: 500 }),
    'The merge did not reach the studio, or its answer did not come back. Check the change before merging again.',
  ],
])('shows %s as its sentence, never as a success', async (_kind, fetch, text) => {
  expect((await merged(vi.fn(fetch))).notice).toEqual({ change: 'PR-7', text, ok: false });
});

it('reads the outside source again after an answer, keeping the list shown meanwhile', async () => {
  const outside: OutsideState = { changes: { source: 'Review' }, merges: true };
  const reply = { changes: { source: 'Review', state: 'ok', changes: [] } };
  const fetch = vi.fn<Fetch>(async (url) =>
    url === workbenchApi.outside ? Response.json(reply) : Response.json({ status: 'merged' }),
  );
  const { result } = renderHook(
    () => {
      const merging = useOutsideMerge('test-token', fetch);
      return { merging, read: useOutside({ outside }, 'work', 'test-token', fetch, merging.epoch) };
    },
    { wrapper: wrapper('en') },
  );
  await waitFor(() => expect(result.current.read).toEqual(reply));
  await act(() => result.current.merging.merge('PR-7'));
  expect(result.current.read).toEqual(reply);
  await waitFor(() =>
    expect(fetch.mock.calls.filter(([url]) => url === workbenchApi.outside)).toHaveLength(2),
  );
});

it('sends one merge for two presses in the same tick', async () => {
  const answer = Promise.withResolvers<Response>();
  const fetch = vi.fn<Fetch>(() => answer.promise);
  const { result } = renderHook(() => useOutsideMerge('test-token', fetch), {
    wrapper: wrapper('en'),
  });
  await act(async () => {
    const first = result.current.merge('PR-7');
    const second = result.current.merge('PR-7');
    answer.resolve(Response.json({ status: 'merged' }));
    await Promise.all([first, second]);
  });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(result.current.notice?.text).toBe('The host merged this change.');
});
