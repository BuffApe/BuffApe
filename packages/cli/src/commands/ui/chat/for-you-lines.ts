/**
 * What the agent chose for the person on Autopilot (it answers the Brief's questions, and so on),
 * on the ask lines' private channel: one `ape-for-you: turn=<launch id> <the choice> // <why it
 * matters>` line per choice, in plain words. Only a planning or design turn on Autopilot is taught
 * the line, and only such a turn's lines are recorded. The chat keeps the last list until a later
 * turn lists others; the person's Keep marks it kept. A kept choice is settled: listed again, it is
 * dropped, and a list of only settled choices leaves the kept record as it is.
 */
import { randomUUID } from 'node:crypto';
import type { AgentsFile, ChosenItem } from '@buffcore/contracts/workbench';
import {
  CHOICE_LENGTH,
  type Chat,
  CONTEXT_LENGTH,
  MAX_CHOICES,
  MAX_SETTLED,
} from '@buffcore/contracts/workbench';
import { askText, part } from './ask-person.ts';
import { CONTEXT_SPLIT, ownLines, PLACEHOLDER, plainLines, splitContext } from './own-lines.ts';
import { isPlanning } from './permissions.ts';

/** The instructions' own words for a choice and its context: echoed back, they are none. */
const CHOICE = '<your choice>';
const WHY = '<why it matters and what changing it would mean>';
/** A choice and its context, each of at most 300 characters, after the marker and the launch id. */
const LONGEST = 700;

type ForYou = { launchId: string; forYou?: boolean; chosen?: ChosenItem[] };

/**
 * The launch's lesson in Autopilot's deciding and the line, on Autopilot's planning and design turns
 * only; it marks the launch, so only a taught launch's lines are recorded.
 */
export function teachForYou(
  selection: ForYou | undefined,
  level: AgentsFile['level'],
  work: Chat['work'],
): string {
  if (!selection || level !== 'auto' || !(isPlanning(work) || work === 'design')) return '';
  selection.forYou = true;
  // Autopilot decides: it asks only what the person alone can decide, and lists what it chose.
  const line = `ape-for-you: turn=${PLACEHOLDER} ${CHOICE}${CONTEXT_SPLIT}${WHY}`;
  return `${askText('ask.autopilot')}\n${askText('ask.forYou', { line })}\n`;
}

/** One line's choice, with why it matters when it gave a usable one; too long, it is no choice. */
function chosenItem(words: string): ChosenItem | undefined {
  const [choice, after] = splitContext(words);
  if (!choice || choice.length > CHOICE_LENGTH || choice === CHOICE) return;
  const context = part(after, CONTEXT_LENGTH, WHY);
  return { choice, ...(context ? { context } : {}) };
}

/** This launch's choices in the text, in order. */
export function forYouItems(text: string, launchId: string): ChosenItem[] {
  return ownLines(text, 'ape-for-you', launchId, LONGEST).flatMap(
    (words) => chosenItem(words) ?? [],
  );
}

/**
 * A turn's choices collected before the settled ones drop: enough that seven new ones survive a
 * re-list of every settled choice. The record keeps seven (`endChosen`).
 */
const COLLECTED = MAX_CHOICES + MAX_SETTLED;

/** Collects a taught turn's choices across its replies, each once, within `COLLECTED`. */
export function forYouReporter(selection: ForYou) {
  return (text: string) => {
    if (!selection.forYou) return;
    for (const item of forYouItems(text, selection.launchId)) {
      const chosen = selection.chosen ?? [];
      if (chosen.length < COLLECTED && !chosen.some((known) => known.choice === item.choice))
        chosen.push(item);
      selection.chosen = chosen;
    }
  };
}

/** The panel shows each choice as plain words, without the line's marker. */
export function plainForYou(text: string): string {
  return plainLines(text, 'ape-for-you', (words) => {
    const item = chosenItem(words);
    if (!item?.context) return askText('ask.chosen', { choice: item?.choice ?? words });
    return askText('ask.chosenWhy', { choice: item.choice, context: item.context });
  });
}

/** The choices the person settled in this chat: the earlier ones, then a kept list's, newest last. */
function settledChoices(previous: Chat['chosen']): string[] {
  const kept = previous?.kept ? previous.items.map((item) => item.choice) : [];
  const all = [...(previous?.settled ?? []), ...kept];
  // Each once, at its latest place, so the cap drops the oldest.
  const latest = [...new Set(all.map((choice) => choice.trim()).reverse())].reverse();
  return latest.filter(Boolean).slice(-MAX_SETTLED);
}

/**
 * A turn's end: one that ended well and listed choices the person has not settled replaces the
 * record with the first seven of them, carrying the settled ones forward, and returns them; any
 * other keeps it.
 */
export function endChosen(
  chat: Chat,
  chosen: readonly ChosenItem[] | undefined,
  turn: string | undefined,
  failed: boolean,
): ChosenItem[] | undefined {
  if (failed || !chosen?.length) return;
  const settled = settledChoices(chat.chosen);
  const items = chosen
    .filter((item) => !settled.includes(item.choice.trim()))
    .slice(0, MAX_CHOICES);
  if (!items.length) return;
  chat.chosen = {
    items,
    at: new Date().toISOString(),
    turn: turn ?? randomUUID(),
    ...(settled.length ? { settled } : {}),
  };
  return items;
}
