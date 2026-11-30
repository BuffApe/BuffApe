import type { WsMessage } from '@buffcore/contracts';
import type { LiveState } from '@buffcore/sdk';
import { describe, expect, it, vi } from 'vitest';
import type { titleDone, titlePiece } from '../../../src/modules/notes/contract.ts';
import { createSuggestTitle, type SuggestTitleShown } from './suggest-title.ts';

const envelope = { id: 'm', seq: 1, sid: 's', at: '2026-10-12T00:00:00.000Z' };
const piece = (text: string): WsMessage<typeof titlePiece> => ({
  t: 'title.piece',
  ...envelope,
  text,
});
const done = (title: string, fallback = false): WsMessage<typeof titleDone> => ({
  t: 'title.done',
  ...envelope,
  title,
  fallback,
});

/** The control with a fake session: what it shows and sends. */
function setup() {
  const shown: SuggestTitleShown[] = [];
  const sent: string[] = [];
  let live: { onMessage(m: unknown): void; onState(s: LiveState): void } | undefined;
  const session = {
    send: vi.fn((_: unknown, f: { text: string }) => sent.push(f.text)),
    close: vi.fn(),
  };
  const started = vi.fn();
  const control = createSuggestTitle({
    live: (on) => {
      started();
      live = on as typeof live;
      return session;
    },
    onChange: (s) => shown.push(s),
  });
  return {
    control,
    session,
    started,
    shown,
    sent,
    last: () => control.shown(),
    server: (m: unknown) => live?.onMessage(m),
    liveState: (s: LiveState) => live?.onState(s),
  };
}

describe('suggest a title', () => {
  it('asks with what was typed and streams the title back', () => {
    const c = setup();
    c.control.press('  Buy rice and limes ');
    expect(c.sent).toEqual(['Buy rice and limes']);
    expect(c.last()).toMatchObject({ state: 'thinking' });
    c.server(piece('A '));
    c.server(piece('first note'));
    expect(c.last()).toMatchObject({ state: 'thinking', title: 'A first note' });
    c.server(done('A first note'));
    expect(c.last()).toEqual({ state: 'idle', title: 'A first note' });
  });

  it('starts nothing before the first press, asks nothing without words, and starts once', () => {
    const c = setup();
    expect(c.started).not.toHaveBeenCalled();
    c.control.press('   ');
    expect(c.started).not.toHaveBeenCalled();
    expect(c.shown).toEqual([]);
    c.control.press('Call the dentist');
    c.control.press('Call the dentist'); // still waiting: ignored
    c.server(done('Dentist'));
    c.control.press('Water the basil');
    expect(c.started).toHaveBeenCalledTimes(1);
    expect(c.sent).toEqual(['Call the dentist', 'Water the basil']);
  });

  it('says when AI is off, and while the session reconnects', () => {
    const c = setup();
    c.control.press('Water the basil');
    c.server(piece('Note'));
    c.server(done('Note', true));
    expect(c.last()).toMatchObject({ title: 'Note', notice: 'ai_off' });
    c.liveState('reconnecting');
    expect(c.last().notice).toBe('reconnecting'); // the connection outranks the last title
    c.liveState('open');
    expect(c.last().notice).toBe('ai_off');
    c.control.press('Water the basil');
    expect(c.last().notice).toBeUndefined(); // a new title: AI's notice goes
    expect(c.last().title).toBeUndefined();
  });

  it('dispose closes the session, if one started', () => {
    const idle = setup();
    idle.control.dispose();
    expect(idle.session.close).not.toHaveBeenCalled();
    const c = setup();
    c.control.press('Call the dentist');
    c.control.dispose();
    expect(c.session.close).toHaveBeenCalled();
  });
});
