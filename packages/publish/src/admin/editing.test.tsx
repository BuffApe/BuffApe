// @vitest-environment jsdom
// A record made in the editor: the address becomes the record's own in place of `?new=`, the same
// editor goes on with it, and each save's reply is what History's Back and the list reopen.
import type { ContentRecordDetail } from '@buffcore/contracts/content';
import { QueryClient, QueryClientProvider } from '@buffcore/sdk/react';
import { act, createElement, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EditorScreenProps } from './editor/EditorScreen.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const api = { call: vi.fn(() => new Promise(() => {})), locale: () => 'en' };
vi.mock('@buffcore/admin-shell', async (load) => ({
  ...(await load<object>()),
  useAdmin: () => ({ api }),
  Loading: () => createElement('p', null, 'loading'),
}));
let editor: EditorScreenProps;
let mounts = 0;
vi.mock('./editor/EditorScreen.tsx', () => ({
  EditorScreen: (props: EditorScreenProps) => {
    editor = props;
    useEffect(() => {
      mounts++;
    }, []);
    return createElement('p', { id: 'title' }, props.record?.content.title ?? '(new)');
  },
}));
const { Editing } = await import('./ContentScreen.tsx');

const saved = (title: string, n: number) =>
  ({
    itemId: '0b7c1d9e-1f43-4a39-9d5e-3c1f2a4b5c6d',
    kind: 'page',
    draftVersionId: `v${n}`,
    revision: `r${n}`,
    content: { title, path: '/a', fields: {}, body: [] },
  }) as unknown as ContentRecordDetail;

let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => act(() => root?.unmount()));

describe('a record made in the editor', () => {
  it('takes its own address, keeps its editor, and reopens with the latest draft', async () => {
    const go = vi.fn();
    let open: (s: Record<string, string>) => void = () => {};
    function Page() {
      const [search, setSearch] = useState<Record<string, string>>({ new: 'page' });
      open = setSearch;
      if (search.view === 'history') return createElement('p', { id: 'title' }, 'history');
      if (search.list) return createElement('p', { id: 'title' }, 'list');
      return createElement(Editing, {
        itemId: search.record ?? null,
        kind: 'page',
        setup: { kinds: [] } as never,
        go: (s, o) => {
          go(s, o);
          setSearch(s);
        },
      });
    }
    const host = document.createElement('div');
    root = createRoot(host);
    const queries = new QueryClient();
    act(() =>
      root?.render(createElement(QueryClientProvider, { client: queries }, createElement(Page))),
    );
    const title = () => host.querySelector('#title')?.textContent;
    expect(title()).toBe('(new)');
    const before = mounts;

    // The first save creates the record: its reply is kept, then the address is replaced.
    act(() => {
      editor.onSaved?.(saved('First', 1));
      editor.onCreated(saved('First', 1).itemId);
    });
    expect(go).toHaveBeenLastCalledWith({ record: saved('First', 1).itemId }, { replace: true });
    expect(mounts).toBe(before);
    act(() => editor.onSaved?.(saved('Second', 2)));

    // To History and back: the record shows its latest saved draft and revision.
    act(() => editor.onHistory());
    expect(title()).toBe('history');
    act(() => open({ record: saved('First', 1).itemId }));
    expect(title()).toBe('Second');
    expect(editor.record?.revision).toBe('r2');

    // From the list: the same.
    act(() => open({ list: '1' }));
    act(() => open({ record: saved('First', 1).itemId }));
    expect(title()).toBe('Second');
    expect(editor.record?.draftVersionId).toBe('v2');
  });
});
