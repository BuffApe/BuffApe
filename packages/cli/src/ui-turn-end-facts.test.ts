import type { Chat } from '@buffcore/contracts/workbench';
import { expect, it } from 'vitest';
import { recordTurnEnd } from './commands/ui/chat/recorded-turn.ts';
import type { Active } from './commands/ui/chat/turn-state.ts';
import { factsChanged, onFactsChanged } from './commands/ui/merge-events.ts';

it("tells the studio's cache the unsaved files changed when a turn ends, and only then", () => {
  const seen: string[] = [];
  const off = onFactsChanged((facts) => seen.push(facts.join('+')));
  try {
    const chat = { messages: [] } as unknown as Chat;
    // A turn that never launched ends nothing.
    recordTurnEnd({ chat } as unknown as Active, false);
    expect(seen).toEqual([]);
    recordTurnEnd({ chat, launched: true, startedAt: Date.now() } as unknown as Active, false);
    expect(seen).toEqual(['unsaved']);
  } finally {
    off();
  }
});

it('a listener that throws never fails the change notice, and the others still hear it', () => {
  const heard: string[][] = [];
  const off = [
    onFactsChanged(() => {
      throw new Error('listener');
    }),
    onFactsChanged((facts) => heard.push(facts)),
  ];
  expect(() => factsChanged('levels', 'unsaved')).not.toThrow();
  expect(heard).toEqual([['levels', 'unsaved']]);
  for (const stop of off) stop();
});
