import type { Chat } from '@buffcore/contracts/workbench';
import { fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SettingsSheet } from '../studio/frame/SettingsSheet.tsx';
import { chimeKeys, forgetChimes, playChime, useChime, wakeOnGesture } from './chime.ts';
import { LoopLocale } from './test/loop-fixture.tsx';

const at = '2026-12-11T10:00:00.000Z';
const base = { id: 'c1', state: 'running', messages: [] } as unknown as Chat;
const asking = (id: string) =>
  ({
    ...base,
    asking: { id, tool: 'Bash', command: 'make', parts: ['make'], at },
  }) as unknown as Chat;

afterEach(() => {
  forgetChimes();
  localStorage.clear();
  vi.unstubAllGlobals();
});

function chimes(first: Chat) {
  const play = vi.fn(() => true);
  const hook = renderHook(({ chat }) => useChime(chat, play), { initialProps: { chat: first } });
  return { play, next: (chat: Chat) => hook.rerender({ chat }) };
}

describe('the chime when the agent needs the person', () => {
  it('plays once for each new permission card, never again for the same one', () => {
    const { play, next } = chimes(base);
    next(asking('a1'));
    expect(play).toHaveBeenCalledTimes(1);
    next(asking('a1'));
    next({ ...asking('a1'), messages: [{ from: 'agent', text: 'still here', at }] } as Chat);
    expect(play).toHaveBeenCalledTimes(1);
    next(base);
    next(asking('a2'));
    expect(play).toHaveBeenCalledTimes(2);
  });

  it('plays for questions and a choice card once the turn ends, never for ordinary messages', () => {
    const { play, next } = chimes(base);
    next({ ...base, messages: [{ from: 'agent', text: 'Working on it', at }] } as Chat);
    expect(play).not.toHaveBeenCalled();
    const waiting = { question: 'Which colour?', at, turn: 't1' };
    next({ ...base, waiting } as Chat);
    expect(play).not.toHaveBeenCalled();
    next({ ...base, state: 'idle', waiting } as Chat);
    expect(play).toHaveBeenCalledTimes(1);
    next({
      ...base,
      state: 'idle',
      chosen: { items: [{ choice: 'Blue' }], at, turn: 't2', kept: true },
    } as Chat);
    expect(play).toHaveBeenCalledTimes(1);
    next({
      ...base,
      state: 'idle',
      chosen: { items: [{ choice: 'Blue' }], at, turn: 't3' },
    } as Chat);
    expect(play).toHaveBeenCalledTimes(2);
  });

  it('stays quiet for what a chat already held when it opened, and when turned off', () => {
    const { play, next } = chimes(asking('a1'));
    expect(play).not.toHaveBeenCalled();
    localStorage.setItem('ape.admin.studio.chime', 'off');
    next(asking('a2'));
    expect(play).not.toHaveBeenCalled();
  });

  it('names each ask by its chat and its own id', () => {
    expect(chimeKeys(asking('a1'))).toEqual(['c1/ask:a1']);
    expect(chimeKeys(base)).toEqual([]);
  });
});

describe('the chime itself', () => {
  function fakeAudio(state: AudioContextState) {
    const oscillators: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }[] = [];
    const node = () => ({ connect: vi.fn((next: unknown) => next) });
    const param = () => ({
      value: 0,
      setValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    });
    const audio = {
      state,
      currentTime: 0,
      destination: {},
      resume: vi.fn(async () => {
        audio.state = 'running';
      }),
      createGain: () => ({ ...node(), gain: param() }),
      createOscillator: () => {
        const oscillator = {
          ...node(),
          type: '',
          frequency: param(),
          start: vi.fn(),
          stop: vi.fn(),
        };
        oscillators.push(oscillator);
        return oscillator;
      },
    };
    vi.stubGlobal(
      'AudioContext',
      class {
        constructor() {
          // biome-ignore lint/correctness/noConstructorReturn: the fake hands back its one context
          return audio;
        }
      },
    );
    return { audio, oscillators };
  }

  it('waits for a click or a key on the page before any sound, as browsers require', () => {
    const { audio, oscillators } = fakeAudio('suspended');
    const stop = wakeOnGesture();
    expect(playChime()).toBe(false);
    fireEvent.keyDown(document.body, { key: 'a' });
    expect(audio.resume).toHaveBeenCalledTimes(1);
    stop();
    return Promise.resolve().then(() => {
      expect(playChime()).toBe(true);
      // Three soft notes, all ended within a second.
      expect(oscillators).toHaveLength(3);
      for (const note of oscillators) {
        const end = note.stop.mock.calls[0]?.[0] as number;
        expect(end).toBeLessThan(1);
      }
    });
  });

  it('plays nothing where the browser has no Web Audio', () => {
    expect(playChime()).toBe(false);
    expect(() => wakeOnGesture()()).not.toThrow();
  });
});

describe('the chime switch in settings', () => {
  it('is on by default, and the person can turn it off for good', () => {
    const sheet = () =>
      render(
        <LoopLocale>
          <SettingsSheet
            level="guide"
            product={{ name: 'Notes', branch: 'main', agent: { name: 'Codex', line: '' } }}
            onClose={() => {}}
            onLevel={() => {}}
          />
        </LoopLocale>,
      );
    const first = sheet();
    const sound = screen.getByRole('switch', { name: 'Sound when the agent needs you' });
    expect(sound.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(sound);
    expect(localStorage.getItem('ape.admin.studio.chime')).toBe('off');
    first.unmount();
    sheet();
    expect(
      screen
        .getByRole('switch', { name: 'Sound when the agent needs you' })
        .getAttribute('aria-checked'),
    ).toBe('false');
  });
});
