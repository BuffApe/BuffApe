import type { StudioState } from '@buffcore/contracts/workbench';
import { describe, expect, it, vi } from 'vitest';
import { type Notice, studioPost, studioReadNotice } from './studio-post.ts';

type Entry = NonNullable<NonNullable<StudioState['work']>['merges']>[number];
const entry = (change: string, kind: Entry['kind'], detail: string): Entry => ({
  change,
  head: change === 'C-001' ? 'a'.repeat(40) : 'b'.repeat(40),
  kind,
  at: '2026-11-12T10:00:00.000Z',
  detail,
});
const state = (...merges: Entry[]): StudioState => ({
  product: { name: 'Fixture', branch: 'main' },
  agents: { file: null, found: [] },
  stack: { state: 'stopped', app: '', admin: '', api: '' },
  runs: {},
  seeds: [],
  work: { worktrees: [], clashes: [], merging: null, merges },
});
const receipt = entry('C-001', 'merged', 'The host merged C-001. Receipt: <b>one</b>');
const waiting = entry('C-002', 'waiting', 'Waiting for the host to merge. Asked now.');
const finished = entry('C-002', 'merged', 'The host merged C-002.');

const key = (e: Entry) => `${e.change}:${e.head}:${e.kind}`;
describe('the studio notice for host merges', () => {
  it('shows each change its own outcome as C-002 goes from pending to completed', () => {
    const seen = new Set<string>();
    const first = studioReadNotice(state(receipt), seen)(undefined);
    expect(first).toEqual({ text: receipt.detail, merge: 'outcome', shown: [key(receipt)] });
    seen.add(key(receipt));
    // The receipt stays until a newer one arrives; the wait is shown beside it.
    const beside = studioReadNotice(state(receipt, waiting), seen)(first);
    expect(beside).toEqual({
      text: `${receipt.detail} ${waiting.detail}`,
      merge: 'waiting',
      kept: receipt.detail,
      shown: [key(receipt)],
    });
    const done = studioReadNotice(state(receipt, finished), seen)(beside);
    expect(done).toEqual({ text: finished.detail, merge: 'outcome', shown: [key(finished)] });
    seen.add(key(finished));
    // Seen outcomes are not shown again; the last one stays until something replaces it.
    expect(studioReadNotice(state(receipt, finished), seen)(done)).toEqual(done);
  });
  it('keeps an outcome through a wait that ends, and never puts the wait in its place', () => {
    const seen = new Set([key(receipt)]);
    const shown: Notice = { text: receipt.detail, merge: 'outcome', shown: [key(receipt)] };
    const during = studioReadNotice(state(receipt, waiting), seen)(shown);
    expect(during?.text).toBe(`${receipt.detail} ${waiting.detail}`);
    expect(during?.merge).toBe('waiting');
    // One poll later and once the server stops listing the wait, the receipt is still there.
    expect(studioReadNotice(state(receipt, waiting), seen)(during)).toEqual(during);
    expect(studioReadNotice(state(receipt), seen)(during)).toMatchObject({
      text: receipt.detail,
      merge: 'outcome',
    });
  });
  it('keeps the reason of a local refusal when another change is waiting', () => {
    const dirty: Notice = { text: 'C-003 has uncommitted changes.', merge: 'outcome' };
    const read = studioReadNotice(state(waiting), new Set())(dirty);
    expect(read?.text).toBe(`${dirty.text} ${waiting.detail}`);
    expect(read?.kept).toBe(dirty.text);
    expect(studioReadNotice(state(), new Set())(read)).toMatchObject({ text: dirty.text });
  });
  it('is pure: the outcomes it shows are named for the container to mark seen', () => {
    const seen = new Set<string>();
    const update = studioReadNotice(state(receipt, waiting), seen);
    // A chat's refusal holds the place: the receipt is not rendered, so it is not named.
    const refusal = { text: 'Send refused', chat: 'chat' };
    expect(update(refusal)).toBe(refusal);
    const shown = update(undefined);
    expect(shown).toMatchObject({ merge: 'waiting', shown: [key(receipt)] });
    expect(update(undefined)).toEqual(shown);
    expect(seen.size).toBe(0);
  });
  it('keeps no waiting state of its own: the wait ends when the server stops listing it', () => {
    const seen = new Set<string>();
    const shown = studioReadNotice(state(waiting), seen)(undefined);
    expect(shown).toMatchObject({ merge: 'waiting' });
    expect(studioReadNotice(state(waiting), seen)(shown)).toEqual(shown);
    expect(studioReadNotice(state(), seen)(shown)).toBeUndefined();
    // The immediate line of a POST is replaced the same way: the branch moved, so nothing waits.
    expect(studioReadNotice(state(), seen)({ text: 'Waiting.', merge: 'waiting' })).toBeUndefined();
  });
  it('still clears a finished chat refusal and leaves other notices alone', () => {
    const busy = { text: 'Busy', chat: 'chat', busy: true };
    const seen = new Set<string>();
    expect(studioReadNotice(state(), seen)(busy)).toBeUndefined();
    const running = { ...state(), chats: [{ id: 'chat', title: 'x', state: 'running' as const }] };
    expect(studioReadNotice(running as StudioState, seen)(busy)).toBe(busy);
  });
  it.each([202, 409, 200])(
    'shows the merge answer at HTTP %i without calling it offline',
    async (status) => {
      const text =
        status === 202
          ? 'Waiting for the host to merge.'
          : status === 409
            ? 'Host refused. Reason: queue.stale.'
            : 'Host merged. Receipt: <b>receipt</b>';
      const fetch = vi.fn(async () =>
        Response.json({ ok: status === 200, detail: text }, { status }),
      );
      let notice: Notice | undefined;
      const read = vi.fn(async () => {});
      const trouble = vi.fn();
      const post = studioPost(
        fetch as typeof globalThis.fetch,
        {},
        read,
        (update) => {
          notice = update(notice);
        },
        trouble,
        'Offline',
        'no answer yet',
      );
      await post('/api/merge', { change: 'C-001' });
      expect(notice).toMatchObject({ text, merge: status === 202 ? 'waiting' : 'outcome' });
      expect(trouble).not.toHaveBeenCalled();
      expect(read).toHaveBeenCalledOnce();
    },
  );
});
