// @vitest-environment node
// The editor's actions: each first finishes the save and names the draft saved; with nothing saved,
// a failed save or someone else's save, it sends nothing and says why; "Done." only after the call.
// Preview opens its tab on the click and fills it, or closes it again.
import { describe, expect, it, vi } from 'vitest';
import { act, preview, why } from './actions.ts';
import type { Settled } from './useDraft.ts';

const words = { done: 'Done.', saveFailed: 'failed', nothingSaved: 'unsaved', staleFirst: 'stale' };
const saved: Settled = { ok: true, itemId: 'i1', versionId: 'v1', revision: 'r1' };
const settled = (s: Settled) => async () => s;

describe('act', () => {
  it('runs on the draft just saved, then says Done', async () => {
    const run = vi.fn(async () => ({}));
    expect(await act(settled(saved), run, words)).toEqual({ notice: 'Done.' });
    expect(run).toHaveBeenCalledWith({ versionId: 'v1', revision: 'r1' }, 'i1');
  });

  it.each([
    ['unsaved', 'unsaved'],
    ['failed', 'failed'],
    ['stale', 'stale'],
  ] as const)('sends nothing when the draft is %s', async (reason, problem) => {
    const run = vi.fn();
    expect(await act(settled({ ok: false, reason }), run, words)).toEqual({ problem });
    expect(run).not.toHaveBeenCalled();
    expect(why({ ok: false, reason }, words)).toBe(problem);
  });

  it('shows the call’s refusal, never Done', async () => {
    const error = new Error('refused');
    const run = vi.fn(async () => {
      throw error;
    });
    expect(await act(settled(saved), run, words)).toEqual({ error });
  });
});

describe('preview', () => {
  const tab = () => ({ close: vi.fn(), location: { href: '' }, opener: {} as unknown });

  it('opens the tab first, then fills it with the saved draft’s page', async () => {
    const t = tab();
    const load = vi.fn(async () => ({ html: '<p>Hi</p>' }));
    const out = await preview(
      () => t,
      settled(saved),
      load,
      words,
      (html) => `blob:${html}`,
    );
    expect(out).toEqual({});
    expect(load).toHaveBeenCalledWith('i1');
    expect(t.location.href).toBe('blob:<p>Hi</p>');
    expect(t.opener).toBeNull();
  });

  it('closes the tab when nothing is saved, or the page fails', async () => {
    const t = tab();
    expect(
      await preview(() => t, settled({ ok: false, reason: 'unsaved' }), vi.fn(), words),
    ).toEqual({
      problem: 'unsaved',
    });
    expect(t.close).toHaveBeenCalled();
    const u = tab();
    const error = new Error('gone');
    const load = async () => {
      throw error;
    };
    expect(await preview(() => u, settled(saved), load, words)).toEqual({ error });
    expect(u.close).toHaveBeenCalled();
  });

  it('makes the page a file of its own by default', async () => {
    const t = tab();
    await preview(
      () => t,
      settled(saved),
      async () => ({ html: '<p>x</p>' }),
      words,
    );
    expect(t.location.href).toMatch(/^blob:/);
  });

  it('works when the browser opened no tab', async () => {
    const load = vi.fn(async () => ({ html: '' }));
    expect(await preview(() => null, settled(saved), load, words)).toEqual({});
    expect(
      await preview(() => null, settled({ ok: false, reason: 'failed' }), load, words),
    ).toEqual({
      problem: 'failed',
    });
  });
});
