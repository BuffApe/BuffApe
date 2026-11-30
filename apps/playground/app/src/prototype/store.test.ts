// Notes' store: the seeds, the save (and its failures), the AI title, the list and signing in.
import { describe, expect, it } from 'vitest';
import { NOTES_STATES, START_SCREENS, seedFor } from '../../../prototype/seeds.ts';
import {
  type NotesAction,
  type NotesPage,
  reduce,
  suggestedTitleFor,
  titleOf,
} from '../../../prototype/store.ts';

const doAll = (page: NotesPage, actions: NotesAction[]) => actions.reduce(reduce, page);

describe("Notes' store", () => {
  it('gives every named state its screen, and a page of its own', () => {
    for (const state of NOTES_STATES) {
      const page = seedFor(state);
      expect(page.screen, state).toBe(START_SCREENS[state]);
      expect(seedFor(state), state).not.toBe(page);
    }
  });

  it('keeps a saved note with its title, words and sample time, newest first', () => {
    const page = doAll(seedFor('one'), [
      { type: 'draft', value: 'Oat milk, lemons and a bag of rice.' },
      { type: 'suggest' },
      { type: 'suggested', title: 'Groceries for Monday' },
      { type: 'save' },
      { type: 'saved' },
    ]);
    expect(page.notes[0]).toMatchObject({
      title: 'Groceries for Monday',
      body: 'Oat milk, lemons and a bag of rice.',
      createdAt: '2026-10-26T09:30:00.000Z',
    });
    expect(page.notes).toHaveLength(2);
    expect(page.draft).toBe('');
    expect(page.saved).toBe('Groceries for Monday');
    expect(page.savedByAi).toBe(true);
    expect(page.saving).toBe(false);
    expect(page.sequence).toBe(1);
  });

  it('saves without AI with a plain title from the first line', () => {
    const page = doAll(seedFor('suggestion-off'), [
      { type: 'draft', value: 'Pick up the bike from the repair shop on Friday.' },
      { type: 'save' },
      { type: 'saved' },
    ]);
    expect(page.notes[0]?.title).toBe('Pick up the bike from the repair shop on Friday.');
    expect(page.savedByAi).toBe(false);
  });

  it("keeps the words when a save fails, and doesn't save an empty draft", () => {
    const failed = doAll(seedFor('save-failed'), [
      { type: 'retry-save' },
      { type: 'save-failed', reason: 'failed' },
    ]);
    expect(failed.saveError).toBe('failed');
    expect(failed.draft).toBe('Pick up the bike from the repair shop');
    expect(failed.notes).toHaveLength(1);
    const empty = doAll(seedFor('empty'), [{ type: 'save' }, { type: 'saved' }]);
    expect(empty.notes).toHaveLength(0);
    expect(empty.saving).toBe(false);
  });

  it('retries offline and saves once back online', () => {
    const offline = seedFor('offline');
    const stillOff = doAll(offline, [
      { type: 'retry-save' },
      { type: 'save-failed', reason: 'offline' },
    ]);
    expect(stillOff.saveError).toBe('offline');
    const back = doAll(stillOff, [{ type: 'online' }, { type: 'retry-save' }, { type: 'saved' }]);
    expect(back.saveError).toBeNull();
    expect(back.notes).toHaveLength(2);
  });

  it('asks for a title only with words, and leaves AI off alone', () => {
    const typed = reduce(seedFor('one'), { type: 'draft', value: 'Book club on the 20th' });
    const asked = reduce(typed, { type: 'suggest' });
    expect(asked.suggestion).toBe('busy');
    expect(suggestedTitleFor(asked.draft)).toBe('Book club');
    const answered = reduce(asked, { type: 'suggested', title: 'Book club' });
    expect(answered.suggestedTitle).toBe('Book club');
    expect(reduce(seedFor('one'), { type: 'suggest' }).suggestion).toBe('idle');
    expect(reduce(seedFor('suggestion-off'), { type: 'suggest' }).suggestion).toBe('off');
  });

  it('loads the list, or fails and can retry', () => {
    const loaded = doAll(seedFor('slow'), [
      { type: 'load' },
      { type: 'loaded', notes: seedFor('many').notes },
    ]);
    expect(loaded.loading).toBe(false);
    expect(loaded.notes).toHaveLength(7);
    const failed = reduce(seedFor('slow'), { type: 'load-failed' });
    expect(failed.loadError).toBe(true);
    expect(reduce(failed, { type: 'load' }).loading).toBe(true);
  });

  it('signs in, tells a wrong password plainly, and signs out', () => {
    const signedIn = doAll(seedFor('signed-out'), [
      { type: 'email', value: 'mia@example.test' },
      { type: 'password', value: 'correct-horse' },
      { type: 'sign-in' },
      { type: 'signed-in' },
    ]);
    expect(signedIn.session.signedIn).toBe(true);
    expect(signedIn.screen).toBe('notes');
    const wrong = doAll(seedFor('signed-out'), [{ type: 'sign-in' }, { type: 'sign-in-failed' }]);
    expect(wrong.signIn.error).toBe('wrong');
    expect(wrong.signIn.busy).toBe(false);
    expect(reduce(signedIn, { type: 'signed-out' }).screen).toBe('sign-in');
  });

  it('makes a title from the first line, short enough to read', () => {
    expect(titleOf('  Groceries\nRice and limes ')).toBe('Groceries');
    expect(titleOf('')).toBe('');
    expect(titleOf('a'.repeat(80)).length).toBeLessThanOrEqual(64);
  });
});
