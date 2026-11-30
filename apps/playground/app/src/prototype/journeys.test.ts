// Notes' journeys (plan/journeys.md): each replays from its base state to its end state, in the
// same store the app uses.
import { journeyLook, replayJourney } from '@buffcore/app-shell/prototype';
import { describe, expect, it } from 'vitest';
import { NOTES_JOURNEYS } from '../../../prototype/journeys.ts';
import { NOTES_STATES, seedFor } from '../../../prototype/seeds.ts';
import { type NotesScreen, reduce } from '../../../prototype/store.ts';

const at = (key: string, step?: number) => {
  const journey = NOTES_JOURNEYS.find((candidate) => candidate.key === key);
  if (!journey) throw new Error(`No journey ${key}`);
  return replayJourney(seedFor(journey.base), journey, step ?? journey.steps.length - 1, reduce);
};

describe("Notes' journeys", () => {
  it('starts every journey from a named state and lands on a screen', () => {
    const screens = new Set<NotesScreen>(['notes', 'first-note', 'settings', 'sign-in']);
    for (const journey of NOTES_JOURNEYS) {
      expect(NOTES_STATES).toContain(journey.base);
      expect(journey.steps.length).toBeGreaterThan(1);
      for (const step of journey.steps) expect(screens.has(step.screen)).toBe(true);
    }
  });

  it('writes the first note and keeps it', () => {
    const page = at('first-note');
    expect(page.screen).toBe('notes');
    expect(page.notes).toHaveLength(1);
    expect(page.notes[0]?.title).toBe('Groceries for Monday');
    expect(page.draft).toBe('');
    expect(page.saved).toBe('Groceries for Monday');
  });

  it('keeps a second note at the top of the list', () => {
    const page = at('keep-a-note');
    expect(page.notes).toHaveLength(2);
    expect(page.notes[0]?.title).toBe('Pick up the bike');
    expect(page.notes[1]?.title).toBe('Groceries for Sunday');
  });

  it('reads the long list at 130% and back', () => {
    const journey = NOTES_JOURNEYS.find((candidate) => candidate.key === 'bigger-text');
    if (!journey) throw new Error('No bigger-text journey');
    const base = { mode: 'light' as const, locale: 'en', scale: 1 };
    expect(journeyLook(base, journey, 1).scale).toBe(1.3);
    expect(journeyLook(base, journey, 2).scale).toBe(1);
    expect(at('bigger-text').notes).toHaveLength(2);
    expect(at('bigger-text').notes[0]?.title).toBe('The whole trip, in case I forget it again');
  });

  it('keeps the words through a failure, then saves when back online', () => {
    const mid = at('saving-fails', 1);
    expect(mid.saveError).toBe('offline');
    expect(mid.draft).toBe('Pick up the bike from the repair shop');
    const end = at('saving-fails');
    expect(end.saveError).toBeNull();
    expect(end.notes).toHaveLength(2);
    expect(end.saved).toBe('Pick up the bike from the repair shop');
  });

  it('retries a failed list and lands the notes', () => {
    expect(at('slow-load', 0).loadError).toBe(true);
    const page = at('slow-load');
    expect(page.loadError).toBe(false);
    expect(page.notes).toHaveLength(7);
  });

  it('refuses a wrong password, then signs in', () => {
    const wrong = at('sign-in', 1);
    expect(wrong.signIn.error).toBe('wrong');
    expect(wrong.signIn.busy).toBe(false);
    const page = at('sign-in');
    expect(page.session.signedIn).toBe(true);
    expect(page.screen).toBe('notes');
    expect(page.notes).toHaveLength(1);
    expect(page.notes[0]?.title).toBe('Groceries for Sunday');
  });

  it('switches the language in Settings and keeps it on Notes', () => {
    const journey = NOTES_JOURNEYS.find((candidate) => candidate.key === 'another-language');
    if (!journey) throw new Error('No another-language journey');
    const look = journeyLook({ mode: 'light', locale: 'en', scale: 1 }, journey, 2);
    expect(look.locale).toBe('es');
    expect(at('another-language').screen).toBe('notes');
  });
});
