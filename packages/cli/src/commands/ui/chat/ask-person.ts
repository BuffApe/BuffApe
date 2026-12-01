/**
 * The agent asks the person for a decision on the same private channel as an Auto choice: one line
 * of its own top-level reply, carrying this launch's id. Only the turn the studio started for this
 * chat knows the id, so no request from outside the turn can make the page wait.
 */
import { randomUUID, timingSafeEqual } from 'node:crypto';
import type { Chat } from '@buffcore/contracts/workbench';
import { createI18n, matchLocale } from '@buffcore/i18n';
import { en } from './ask-person.en.ts';
import { es } from './ask-person.es.ts';

const words = createI18n({ catalogs: [{ en, es }] });
const askText = (key: string, values?: Record<string, unknown>) =>
  words.t(
    matchLocale(
      (process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || 'en')
        .replace('_', '-')
        .split('.')[0],
      words.locales,
    ),
    key,
    values,
  );

export type Waiting = NonNullable<Chat['waiting']>;
const PLACEHOLDER = '<launch-id>';
const LINE = /^[ \t]*(?:>[ \t]*)*ape-ask: turn=(ape-[a-f0-9]{32}) (.+)$/;
// After launch ids are scrubbed from stored text, the line reads as the question alone.
const SCRUBBED = /^([ \t]*(?:>[ \t]*)*)ape-ask: (?:launchid|turn=\S+) (.+)$/gm;

export function askInstructions(launchId: string): string {
  return `${askText('ask.instructions', { line: `ape-ask: turn=${PLACEHOLDER} <question>` })}\n${askText('ask.launchId', { id: launchId, placeholder: PLACEHOLDER })}\n`;
}

/** The last valid ask line of this launch in the text, or nothing. */
export function askedQuestion(text: string, launchId: string): string | undefined {
  if (!/^ape-[a-f0-9]{32}$/.test(launchId)) return;
  let asked: string | undefined;
  for (const line of text.split(/\r?\n/)) {
    if (line.length > 600) continue;
    const match = LINE.exec(line);
    if (!match || !timingSafeEqual(Buffer.from(match[1] as string), Buffer.from(launchId)))
      continue;
    const question = (match[2] as string).replace(/[\p{Cc}\p{Cf}]/gu, '').trim();
    if (question && question.length <= 500 && !question.includes(PLACEHOLDER)) asked = question;
  }
  return asked;
}

/** Records the turn's question on the launch; the chat shows it once the turn ends. */
export function askReporter(selection: {
  launchId: string;
  record: { id?: string };
  asked?: Waiting;
}) {
  return (text: string) => {
    const question = askedQuestion(text, selection.launchId);
    if (question)
      selection.asked = {
        question,
        at: new Date().toISOString(),
        turn: selection.record.id ?? randomUUID(),
      };
  };
}

/** The panel shows the agent's question as plain words, without the line's marker. */
export function plainAsk(text: string): string {
  return text.includes('ape-ask: ') ? text.replace(SCRUBBED, '$1$2') : text;
}

/** A turn's end: waiting only when it ended well and asked; anything else clears the question. */
export function endWaiting(chat: Chat, asked: Waiting | undefined, failed: boolean): void {
  if (asked && !failed) chat.waiting = asked;
  else delete chat.waiting;
}
