/**
 * What the agent chose for the person on Autopilot (it answers the Brief's questions, and so on),
 * on the ask lines' private channel: one `ape-for-you: turn=<launch id> <the choice in plain words>`
 * line per choice. Only a planning or design turn on Autopilot is taught the line, and only such a
 * turn's lines are recorded. The chat keeps the last list until a later turn lists others; the
 * person's Keep marks it kept.
 */
import { randomUUID } from 'node:crypto';
import type { AgentsFile } from '@buffcore/contracts/workbench';
import { CHOICE_LENGTH, type Chat, MAX_CHOICES } from '@buffcore/contracts/workbench';
import { askText } from './ask-person.ts';
import { ownLines, PLACEHOLDER, plainLines } from './own-lines.ts';
import { isPlanning } from './permissions.ts';

/** The instructions' own words for a choice: echoed back, they are no choice. */
const CHOICE = '<your choice>';
/** A choice of at most 300 characters, after the marker and the launch id. */
const LONGEST = 400;

type ForYou = { launchId: string; forYou?: boolean; chosen?: string[] };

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
  return `${askText('ask.autopilot')}\n${askText('ask.forYou', { line: `ape-for-you: turn=${PLACEHOLDER} ${CHOICE}` })}\n`;
}

/** This launch's choices in the text, in order. */
export function forYouItems(text: string, launchId: string): string[] {
  return ownLines(text, 'ape-for-you', launchId, LONGEST).filter(
    (choice) => choice.length <= CHOICE_LENGTH && choice !== CHOICE,
  );
}

/** Collects a taught turn's choices across its replies: at most seven, each once. */
export function forYouReporter(selection: ForYou) {
  return (text: string) => {
    if (!selection.forYou) return;
    for (const choice of forYouItems(text, selection.launchId)) {
      const chosen = selection.chosen ?? [];
      if (chosen.length < MAX_CHOICES && !chosen.includes(choice)) chosen.push(choice);
      selection.chosen = chosen;
    }
  };
}

/** The panel shows each choice as plain words, without the line's marker. */
export function plainForYou(text: string): string {
  return plainLines(text, 'ape-for-you', (choice) => askText('ask.chosen', { choice }));
}

/** A turn's end: one that ended well and listed choices replaces the record; any other keeps it. */
export function endChosen(
  chat: Chat,
  chosen: string[] | undefined,
  turn: string | undefined,
  failed: boolean,
): void {
  if (failed || !chosen?.length) return;
  chat.chosen = { items: chosen, at: new Date().toISOString(), turn: turn ?? randomUUID() };
}
