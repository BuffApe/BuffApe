// @vitest-environment jsdom
// The draft as the editor keeps it, against a fake API: created at its first save with a title and
// a path, then saved with the draft and revision it last saw; someone else's save stops it; a
// failed save is tried again, later each time; a refusal isn't; leaving sends what waits; and a
// publish names only a draft that was saved.
import type { ContentRecordDetail, SavedBlock } from '@buffcore/contracts/content';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  editorIndex,
  RETRY_MAX_MS,
  RETRY_TIMES,
  retryDelay,
  savable,
  savedIndex,
  useDraft,
  WAIT_MS,
} from './useDraft.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
type Draft = ReturnType<typeof useDraft>;

const detail = (n: number, patch: Partial<ContentRecordDetail> = {}) =>
  ({
    itemId: 'item-1',
    kind: 'page',
    draftVersionId: `v${n}`,
    revision: `r${n}`,
    status: 'draft',
    updatedAt: '2026-12-10T09:00:00.000Z',
    content: { title: 'T', path: '/t', fields: {}, body: [] },
    ...patch,
  }) as unknown as ContentRecordDetail;
const refusal = (status: number, code: string) => Object.assign(new Error(code), { status, code });

let root: ReturnType<typeof createRoot> | undefined;
let draft: Draft;
function mount(
  api: { call: ReturnType<typeof vi.fn> },
  record: ContentRecordDetail | null,
  onCreated = vi.fn(),
  onSaved = vi.fn(),
) {
  function Probe() {
    draft = useDraft(
      api as never,
      record,
      record ? null : { kind: 'page', locale: 'en', path: '' },
      onCreated,
      onSaved,
    );
    return null;
  }
  root = createRoot(document.createElement('div'));
  act(() => root?.render(createElement(Probe)));
  return onCreated;
}
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const change = (patch: Parameters<Draft['change']>[0]) => act(() => draft.change(patch));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  vi.useRealTimers();
});

describe('saving', () => {
  it('creates at the first save with a title and a path, then updates from what it saved', async () => {
    const api = {
      call: vi.fn(async (route: { name: string }) =>
        route.name === 'create_record' ? detail(1) : detail(2),
      ),
    };
    const onCreated = mount(api, null);
    change({ title: 'Hello' });
    await wait(WAIT_MS);
    expect(api.call).not.toHaveBeenCalled();
    expect(await act(() => draft.settle())).toEqual({ ok: false, reason: 'unsaved' });
    change({ path: '/hello' });
    await wait(WAIT_MS);
    expect((api.call.mock.calls[0] as unknown[])[1]).toMatchObject({
      body: { kind: 'page', content: { title: 'Hello', path: '/hello' } },
    });
    expect(onCreated).toHaveBeenCalledWith('item-1');
    change({ body: [{ type: 'paragraph', version: 1, settings: { text: 'Hi' } }] });
    await wait(WAIT_MS);
    expect((api.call.mock.calls[1] as unknown[])[1]).toMatchObject({
      params: { itemId: 'item-1' },
      body: { baseVersionId: 'v1', revision: 'r1' },
    });
    expect(draft.state).toBe('saved');
    expect(await act(() => draft.settle())).toEqual({
      ok: true,
      itemId: 'item-1',
      versionId: 'v2',
      revision: 'r2',
    });
  });

  it('stops at someone else’s save, and names it', async () => {
    const api = { call: vi.fn(async () => Promise.reject(refusal(409, 'draft_stale'))) };
    mount(api, detail(1));
    change({ title: 'Mine' });
    await wait(WAIT_MS);
    expect(draft.stale).toBe(true);
    change({ title: 'Mine again' });
    await wait(WAIT_MS * 5);
    expect(api.call).toHaveBeenCalledTimes(1);
    expect(await act(() => draft.settle())).toEqual({ ok: false, reason: 'stale' });
  });

  it('tries a failed save again, waiting longer each time, and Retry tries now', async () => {
    let fail = 2;
    const api = {
      call: vi.fn(async () => (fail-- > 0 ? Promise.reject(new Error('offline')) : detail(2))),
    };
    mount(api, detail(1));
    change({ title: 'Kept' });
    await wait(WAIT_MS);
    expect(draft.state).toBe('failed');
    await wait(retryDelay(0));
    expect(api.call).toHaveBeenCalledTimes(2);
    await wait(retryDelay(1));
    expect(api.call).toHaveBeenCalledTimes(3);
    expect(draft.state).toBe('saved');
    expect(retryDelay(20)).toBe(RETRY_MAX_MS);
    fail = 1;
    change({ title: 'Again' });
    await wait(WAIT_MS);
    expect(draft.state).toBe('failed');
    await act(() => draft.retry());
    expect(draft.state).toBe('saved');
  });

  it('gives up after five tries, and shows Retry', async () => {
    const api = { call: vi.fn(async () => Promise.reject(new Error('offline'))) };
    mount(api, detail(1));
    change({ title: 'Kept' });
    await wait(WAIT_MS);
    for (let n = 0; n < RETRY_TIMES + 3; n++) await wait(RETRY_MAX_MS);
    expect(api.call).toHaveBeenCalledTimes(1 + RETRY_TIMES);
    expect(draft.state).toBe('failed');
  });

  it('never tries a create again by itself: a lost reply must not make two records', async () => {
    const api = { call: vi.fn(async () => Promise.reject(new Error('offline'))) };
    mount(api, null);
    change({ title: 'New', path: '/new' });
    await wait(WAIT_MS);
    await wait(RETRY_MAX_MS * 3);
    expect(api.call).toHaveBeenCalledTimes(1);
    expect(draft.state).toBe('failed');
    api.call.mockResolvedValueOnce(detail(1) as never);
    await act(() => draft.retry());
    expect(api.call).toHaveBeenCalledTimes(2);
    expect(draft.state).toBe('saved');
  });

  it('hands each saved draft on, as the server returned it', async () => {
    const api = { call: vi.fn(async () => detail(2)) };
    const onSaved = vi.fn();
    mount(api, detail(1), vi.fn(), onSaved);
    change({ title: 'Kept' });
    await wait(WAIT_MS);
    expect(onSaved).toHaveBeenCalledWith(detail(2));
  });

  it('does not repeat a refused save, and a publish then names nothing', async () => {
    const api = { call: vi.fn(async () => Promise.reject(refusal(400, 'invalid_settings'))) };
    mount(api, detail(1));
    change({ title: 'Bad' });
    await wait(WAIT_MS * 40);
    expect(api.call).toHaveBeenCalledTimes(1);
    expect(await act(() => draft.settle())).toEqual({ ok: false, reason: 'failed' });
  });

  it('sends what waits when the editor closes, and asks before the tab does', async () => {
    const api = { call: vi.fn(async () => detail(2)) };
    mount(api, detail(1));
    change({ title: 'Leaving' });
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    act(() => root?.unmount());
    root = undefined;
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(api.call).toHaveBeenCalledTimes(1);
    expect((api.call.mock.calls[0] as unknown[])[1]).toMatchObject({
      body: { content: { title: 'Leaving' } },
    });
  });

  it('makes one last try as the editor closes, and nothing after', async () => {
    const api = { call: vi.fn(async () => Promise.reject(new Error('offline'))) };
    mount(api, detail(1));
    change({ title: 'Leaving' });
    act(() => root?.unmount());
    root = undefined;
    await act(() => vi.advanceTimersByTimeAsync(RETRY_MAX_MS * 4));
    expect(api.call).toHaveBeenCalledTimes(1);
  });
});

describe('what a save sends', () => {
  const body: SavedBlock[] = [
    { type: 'paragraph', version: 1, settings: { text: 'Hi' } },
    { type: 'image', version: 1, settings: {} },
    { type: 'heading', version: 1, settings: { level: 2, text: ' ' } },
    { type: 'image', version: 1, settings: { uploadId: 'u1', alt: '' } },
    { type: 'heading', version: 1, settings: { level: 2, text: 'Title' } },
    { type: 'heading', version: 1, settings: { level: 2 } },
  ];
  it('leaves out an image without its file and a heading without words', () => {
    expect(savable(body).map((b) => b.type)).toEqual(['paragraph', 'image', 'heading']);
  });
  it('maps a refusal’s saved place to the editor’s, and back', () => {
    expect([0, 1, 2, 3].map((i) => editorIndex(body, i))).toEqual([0, 3, 4, -1]);
    expect([0, 1, 2, 3, 4, 9].map((i) => savedIndex(body, i))).toEqual([0, -1, -1, 1, 2, -1]);
  });
});
