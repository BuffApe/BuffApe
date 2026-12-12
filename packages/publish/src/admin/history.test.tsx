// @vitest-environment jsdom
// Restore from History names the draft's revision as History first read it, so a save made since
// is refused by the server, never overwritten; the screen then asks for a Reload and doesn't send
// the restore again by itself. Its confirm text names the draft and its schedule.
import { adminCatalog } from '@buffcore/admin-shell/catalogs';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { QueryClient, QueryClientProvider } from '@buffcore/sdk/react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from './i18n/en.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ID = '01900000-0000-7000-8000-0000000000';
const draft = { revision: 'a'.repeat(32), publishAt: '2026-12-20T09:00:00.000Z' };
const saved = { ...draft, revision: 'b'.repeat(32) };
let server = draft;
const restores: { revision: string }[] = [];
const stale = Object.assign(new Error('draft_stale'), { status: 409, code: 'draft_stale' });
const api = {
  locale: () => 'en',
  call: vi.fn(async (route: { name: string }, input: { body?: { revision: string } }) => {
    if (route.name === 'get_record')
      return { itemId: `${ID}a1`, title: 'Home', kind: 'page', ...server };
    if (route.name === 'list_versions')
      return {
        items: [
          { versionId: `${ID}d2`, versionNo: 2, state: 'draft', savedBy: 'u2' },
          { versionId: `${ID}d1`, versionNo: 1, state: 'live', savedBy: 'u1' },
        ].map((v) => ({ ...v, savedAt: '2026-12-09T09:00:00.000Z', publishedAt: null })),
      };
    if (route.name === 'get_version')
      return { versionId: `${ID}d1`, versionNo: 1, content: { body: [] } };
    restores.push(input.body as { revision: string });
    if (input.body?.revision !== server.revision) throw stale;
    return {};
  }),
};
vi.mock('@buffcore/admin-shell', async (load) => ({
  ...(await load<object>()),
  useAdmin: () => ({ api, me: { user: { id: 'u1', name: 'Ana' } } }),
}));
const { HistoryScreen } = await import('./history/HistoryScreen.tsx');

let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => act(() => root?.unmount()));
const settle = () => act(() => new Promise((r) => setTimeout(r, 20)));

describe('restore from History', () => {
  it('names the draft History read, and asks for a Reload when it changed since', async () => {
    const onBack = vi.fn();
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    const queries = new QueryClient();
    const translator = createI18n({ catalogs: [adminCatalog, { en }], locale: 'en' });
    act(() =>
      root?.render(
        <QueryClientProvider client={queries}>
          <I18nProvider translator={translator}>
            <HistoryScreen itemId={`${ID}a1`} label={(t) => t} onBack={onBack} />
          </I18nProvider>
        </QueryClientProvider>,
      ),
    );
    await settle();
    expect(host.textContent).toContain('and cancels its schedule to go live');
    const restore = () =>
      [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Restore'));

    // Someone saves the draft; History's record is read again behind the screen.
    server = saved;
    await act(() => queries.invalidateQueries());
    await settle();
    await act(async () => restore()?.click());
    await settle();
    expect(restores).toEqual([expect.objectContaining({ revision: draft.revision })]);
    expect(host.textContent).toContain('This draft changed since you opened History');
    expect(restore()?.disabled).toBe(true);
    expect(onBack).not.toHaveBeenCalled();
    await settle();
    expect(restores).toHaveLength(1);

    // Reload reads the draft again; the restore then names it.
    const reload = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Reload');
    await act(async () => reload?.click());
    await settle();
    expect(host.textContent).not.toContain('This draft changed since you opened History');
    await act(async () => restore()?.click());
    await settle();
    expect(restores.at(-1)).toEqual(expect.objectContaining({ revision: saved.revision }));
    expect(onBack).toHaveBeenCalledOnce();
  });
});
