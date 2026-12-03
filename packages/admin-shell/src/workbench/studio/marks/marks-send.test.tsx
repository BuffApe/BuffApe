import { createI18n } from '@buffcore/i18n';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { AgentPanel } from '../frame/AgentPanel.tsx';
import { useTurnDraft } from '../frame/useTurnDraft.ts';
import { studioCatalog } from '../i18n/index.ts';
import { type Mark, type MarksPage, marks } from './marks.ts';
import { marksMessage } from './marks-message.ts';

const key = 'C-004:v2';
const picture = (n: number) => ({
  kind: 'image' as const,
  type: 'image/png' as const,
  data: `AAA${n}`,
});
const comment: Omit<Mark, 'id'> = {
  kind: 'comment',
  note: 'Show the price with the pot: $42.',
  part: 'Price',
  place: { screen: 'Plant detail', device: 'desktop', journey: 'order', step: 1 },
  view: { width: 1280, height: 800 },
  box: { x: 610, y: 120, w: 0, h: 0 },
};
const area: Omit<Mark, 'id'> = {
  kind: 'area',
  note: 'Pots as pictures.',
  place: { screen: 'Plant detail', device: 'mobile', journey: 'order', step: 1 },
  view: { width: 390, height: 844 },
  box: { x: 20, y: 300, w: 300, h: 80 },
  // Marked with the list scrolled 640 px down: the agent is told where it is on the page.
  scroll: { page: { x: 0, y: 0 }, inner: { x: 0, y: 640 } },
};
const drawing: Omit<Mark, 'id'> = {
  kind: 'draw',
  note: '',
  place: { screen: 'Plant detail', device: 'desktop', journey: 'order', step: 1 },
  view: { width: 1280, height: 800 },
  points: [
    [600, 500],
    [700, 520],
  ],
};
afterEach(() => marks.reset());

describe('one message for many marks', () => {
  const t = createI18n({ catalogs: [studioCatalog], locale: 'en' }).forLocale('en');
  it('carries every mark with its number, part, screen, device, place and note, then the rest', () => {
    const sheet = {
      marks: [comment, area, drawing].map((m, i) => ({ ...m, id: i + 1 })),
      more: 'And the basket keeps the pot.',
    };
    const text = marksMessage(sheet, { change: 'C-004', version: 'v2', pictures: 2 }, t, 'en');
    expect(text).toBe(
      [
        '3 changes on C-004 v2, marked on the running prototype. Say in your reply whether they fix this version or need a change in the plan.',
        'A picture of each of the 2 marked screens is attached, with the marks drawn and numbered.',
        '',
        '1. Comment on Price, on Plant detail · Desktop (at x 610, y 120 of the page, on a 1,280 × 800 px screen; journey "order", step 2): Show the price with the pot: $42.',
        '2. Area, on Plant detail · Mobile (x 20, y 940 of the page, 300 × 80 px, on a 390 × 844 px screen; journey "order", step 2): Pots as pictures.',
        '3. Drawing, on Plant detail · Desktop (x 600, y 500 of the page, 100 × 20 px, on a 1,280 × 800 px screen; journey "order", step 2): (no note)',
        '',
        'Anything else: And the basket keeps the pot.',
      ].join('\n'),
    );
  });
});

/** The chat panel of the Prototype page, its draft kept by the composer's own queue. */
function Panel({
  status,
  send,
}: {
  status: 'running' | 'idle';
  send: (text: string, attachments?: unknown) => Promise<boolean>;
}) {
  const draft = useTurnDraft('prototype', status, send, {
    owner: send,
    turn: 'turn-1',
    succeeded: status === 'idle',
  });
  return (
    <AgentPanel
      where="this computer"
      agent={{
        name: 'Claude Code',
        about: 'Prototype',
        messages: [],
        running: status === 'running',
        turn: { composer: draft.composer },
      }}
    />
  );
}

function open(shoot: MarksPage['shoot']) {
  marks.activate({ key, change: 'C-004', version: 'v2', locale: 'en', mode: 'light', shoot });
  for (const mark of [comment, area, drawing]) marks.add(key, mark);
}

describe('the change list and the one Send', () => {
  it('while the agent works, waits as one card and goes as one message when the turn ends', async () => {
    const shoot = vi.fn(async () => picture(shoot.mock.calls.length));
    const send = vi.fn(async () => true);
    open(shoot);
    const view = render(
      <LoopLocale>
        <Panel status="running" send={send} />
      </LoopLocale>,
    );
    const list = screen.getByRole('region', { name: 'Changes' });
    expect(within(list).getByText('Changes · 3')).toBeTruthy();
    fireEvent.change(within(list).getByLabelText('What should change at mark 3'), {
      target: { value: 'Free delivery first.' },
    });
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Send 3 changes to Claude Code' })),
    );
    // One picture per marked screen and device: the desktop marks share one.
    expect(shoot).toHaveBeenCalledTimes(2);
    expect((shoot.mock.calls as unknown as unknown[][])[0]?.[0]).toMatchObject({
      journey: 'order',
      step: 1,
      view: { width: 1280, height: 800 },
      marks: [
        { n: 1, kind: 'comment', box: comment.box },
        { n: 3, kind: 'draw', points: drawing.points },
      ],
    });
    expect(send).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'Changes' })).toBeNull();
    const card = screen.getByRole('region', { name: '3 changes on C-004 v2' });
    expect(within(card).getByText('Free delivery first.')).toBeTruthy();
    expect(within(card).getByText('2 pictures of the marked screens')).toBeTruthy();
    expect(screen.getByText('Waiting: sends when Claude Code finishes this turn')).toBeTruthy();
    await act(async () =>
      view.rerender(
        <LoopLocale>
          <Panel status="idle" send={send} />
        </LoopLocale>,
      ),
    );
    expect(send).toHaveBeenCalledTimes(1);
    const [text, attachments] = send.mock.calls[0] as unknown as [string, unknown[]];
    expect(text).toContain('1. Comment on Price, on Plant detail · Desktop');
    expect(text).toContain('3. Drawing, on Plant detail · Desktop');
    expect(text).toContain('Free delivery first.');
    expect(attachments).toEqual([picture(1), picture(2)]);
    expect(marks.sheet(key).marks).toEqual([]);
  });

  it('Back to the box lists the marks again and gives the box its own words', async () => {
    const send = vi.fn(async () => true);
    open(async () => undefined);
    render(
      <LoopLocale>
        <Panel status="running" send={send} />
      </LoopLocale>,
    );
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Send 3 changes to Claude Code' })),
    );
    // No picture could be taken: nothing went, the marks stay, and they can go without it.
    expect(screen.getByText(/pictures of the marked screens could not be taken/)).toBeTruthy();
    expect(screen.queryByText('Waiting: sends when Claude Code finishes this turn')).toBeNull();
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Send without the pictures' })),
    );
    expect(screen.getByText('No pictures: the running app could not be shot.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back to the box' }));
    expect(screen.getByRole('region', { name: 'Changes' })).toBeTruthy();
    expect(marks.sheet(key).marks).toHaveLength(3);
    expect(send).not.toHaveBeenCalled();
  });

  it('a mark made while the message waits takes it out of the queue', async () => {
    const send = vi.fn(async () => true);
    open(async () => picture(1));
    render(
      <LoopLocale>
        <Panel status="running" send={send} />
      </LoopLocale>,
    );
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Send 3 changes to Claude Code' })),
    );
    act(() => void marks.add(key, area));
    expect(screen.getByRole('button', { name: 'Send 4 changes to Claude Code' })).toBeTruthy();
  });

  it('sends at once when the agent is free, then clears the sheet; Remove and Clear all edit it', async () => {
    const send = vi.fn(async () => true);
    open(async () => picture(1));
    render(
      <LoopLocale>
        <Panel status="idle" send={send} />
      </LoopLocale>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remove mark 2' }));
    expect(screen.getByText('Changes · 2')).toBeTruthy();
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Send 2 changes to Claude Code' })),
    );
    expect(send).toHaveBeenCalledTimes(1);
    expect(marks.sheet(key).marks).toEqual([]);
    for (const mark of [comment, area]) marks.add(key, mark);
    fireEvent.click(await screen.findByRole('button', { name: 'Clear all' }));
    expect(marks.sheet(key).marks).toEqual([]);
  });

  it('keeps every mark when a picture fails, and sends again or without the pictures', async () => {
    const send = vi.fn(async (_text: string, _attachments?: unknown) => true);
    const shoot = vi.fn(async () => undefined as never);
    open(shoot);
    render(
      <LoopLocale>
        <Panel status="idle" send={send} />
      </LoopLocale>,
    );
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Send 3 changes to Claude Code' })),
    );
    expect(send).not.toHaveBeenCalled();
    expect(marks.sheet(key).marks).toHaveLength(3);
    expect(screen.getByText(/2 pictures of the marked screens could not be taken/)).toBeTruthy();
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Send without the pictures' })),
    );
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[1]).toEqual([]);
    expect(marks.sheet(key).marks).toEqual([]);
  });

  it('clears only the marks that went: a mark or a note made while shooting stays', async () => {
    const send = vi.fn(async () => true);
    const waiting: ((picture: unknown) => void)[] = [];
    open(() => new Promise((resolve) => waiting.push(resolve)) as never);
    render(
      <LoopLocale>
        <Panel status="idle" send={send} />
      </LoopLocale>,
    );
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Send 3 changes to Claude Code' })),
    );
    expect(waiting).toHaveLength(2);
    const first = marks.sheet(key).marks[0];
    act(() => {
      marks.add(key, { ...comment, note: 'One more.' });
      if (first) marks.update(key, first.id, { note: 'Changed while shooting.' });
    });
    await act(async () => {
      for (const done of waiting) done(picture(1));
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(marks.sheet(key).marks.map((mark) => mark.note)).toEqual([
      'Changed while shooting.',
      'One more.',
    ]);
  });

  it('keeps the words typed in the box before the marks took over, sent now or after the turn', async () => {
    for (const status of ['idle', 'running'] as const) {
      marks.reset();
      const send = vi.fn(async () => true);
      const view = render(
        <LoopLocale>
          <Panel status={status} send={send} />
        </LoopLocale>,
      );
      fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Also the footer.' } });
      act(() => open(async () => picture(1)));
      await act(async () =>
        fireEvent.click(screen.getByRole('button', { name: 'Send 3 changes to Claude Code' })),
      );
      if (status === 'running')
        await act(async () =>
          view.rerender(
            <LoopLocale>
              <Panel status="idle" send={send} />
            </LoopLocale>,
          ),
        );
      expect(send).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('textbox')).toHaveProperty('value', 'Also the footer.');
      view.unmount();
    }
  });

  it("waits for a mark's scroll from the app before the picture, and shoots it scrolled", async () => {
    const send = vi.fn(async () => true);
    const shoot = vi.fn(async () => picture(1));
    open(shoot);
    const first = marks.sheet(key).marks[0];
    let answer = (_: unknown) => {};
    if (first) marks.asked(first.id, new Promise((resolve) => (answer = resolve)));
    render(
      <LoopLocale>
        <Panel status="idle" send={send} />
      </LoopLocale>,
    );
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Send 3 changes to Claude Code' })),
    );
    expect(shoot).not.toHaveBeenCalled();
    const scroll = { page: { x: 0, y: 0 }, inner: { x: 0, y: 300 } };
    await act(async () => {
      if (first) marks.update(key, first.id, { scroll });
      answer(undefined);
    });
    // The comment, now scrolled, is a screen of its own: three pictures.
    expect(shoot).toHaveBeenCalledTimes(3);
    const bodies = shoot.mock.calls as unknown as [{ scroll?: unknown }][];
    expect(bodies.map(([body]) => body.scroll)).toContainEqual(scroll);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('a scroll the app reports late does not take a waiting card out of the queue', async () => {
    const send = vi.fn(async () => true);
    open(async () => picture(1));
    render(
      <LoopLocale>
        <Panel status="running" send={send} />
      </LoopLocale>,
    );
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Send 3 changes to Claude Code' })),
    );
    const first = marks.sheet(key).marks[0];
    act(() => {
      if (first)
        marks.update(key, first.id, { scroll: { page: { x: 0, y: 5 }, inner: { x: 0, y: 0 } } });
    });
    expect(screen.getByText('Waiting: sends when Claude Code finishes this turn')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Changes' })).toBeNull();
  });
});
