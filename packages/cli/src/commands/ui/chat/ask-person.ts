/**
 * The agent asks the person for decisions on the same private channel as an Auto choice: up to
 * seven lines of its own top-level reply, each carrying this launch's id, one question, perhaps a
 * line on why it matters (after ` // `) and perhaps the answer it recommends (after ` => `). Only
 * the turn the studio started for this chat knows the id, so no request from outside the turn can
 * make the page wait.
 */
import { randomUUID } from 'node:crypto';
import {
  type AskedQuestion,
  type Chat,
  CONTEXT_LENGTH,
  MAX_QUESTIONS,
  QUESTION_LENGTH,
  RECOMMEND_LENGTH,
} from '@buffcore/contracts/workbench';
import { createI18n, matchLocale } from '@buffcore/i18n';
import { en } from './ask-person.en.ts';
import { es } from './ask-person.es.ts';
import { ownLines, PLACEHOLDER, plainLines } from './own-lines.ts';

const words = createI18n({ catalogs: [{ en, es }] });
export const askText = (key: string, values?: Record<string, unknown>) =>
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
/** The instructions' own words for the parts of a line: echoed back, they are no question. */
const QUESTION = '<question>';
const CONTEXT = '<why it matters>';
const RECOMMEND = '<recommended answer>';
/** A question, ` // ` and why it matters, then ` => ` and a recommendation, each within its bound. */
const LONGEST = 1000;
/** The context's separator: two slashes with a space on each side, which a link never has. */
const CONTEXT_SPLIT = ' // ';
const CONTEXT_AT = /(?:^|\s)\/\/(?:\s|$)/;
const RECOMMENDED = /^(.*\S)\s+=>(?:\s+(.*))?$/;

export function askInstructions(launchId: string): string {
  const line = `ape-ask: turn=${PLACEHOLDER} ${QUESTION}${CONTEXT_SPLIT}${CONTEXT} => ${RECOMMEND}`;
  return `${askText('ask.instructions', { line })}\n${askText('ask.launchId', { id: launchId, placeholder: PLACEHOLDER })}\n`;
}

/** A part of the line, unless it is empty, too long or the instructions' own words. */
function part(words: string | undefined, longest: number, own: string) {
  const trimmed = words?.trim();
  return trimmed && trimmed.length <= longest && trimmed !== own ? trimmed : undefined;
}

/**
 * One line's question, with why it matters and its recommendation when it gave usable ones. A part
 * that is too long or the instructions' own words is dropped; the question stays.
 */
function question(words: string): AskedQuestion | undefined {
  const split = RECOMMENDED.exec(words);
  const before = split?.[1] ?? words;
  const cut = CONTEXT_AT.exec(before);
  const asked = (cut ? before.slice(0, cut.index) : before).trim();
  if (!asked || asked.length > QUESTION_LENGTH || asked === QUESTION) return;
  const context = cut && part(before.slice(cut.index + cut[0].length), CONTEXT_LENGTH, CONTEXT);
  const recommend = part(split?.[2], RECOMMEND_LENGTH, RECOMMEND);
  return {
    question: asked,
    ...(context ? { context } : {}),
    ...(recommend ? { recommend } : {}),
  };
}

/** This launch's questions in the text, in order: at most seven; a repeated question counts once. */
export function askedQuestions(text: string, launchId: string): AskedQuestion[] {
  const questions: AskedQuestion[] = [];
  for (const line of ownLines(text, 'ape-ask', launchId, LONGEST)) {
    const asked = question(line);
    if (asked && !questions.some((known) => known.question === asked.question))
      questions.push(asked);
  }
  return questions.slice(0, MAX_QUESTIONS);
}

/** Records the questions of the turn's last reply that asked; the chat shows them once it ends. */
export function askReporter(selection: {
  launchId: string;
  record: { id?: string };
  asked?: Waiting;
}) {
  return (text: string) => {
    const questions = askedQuestions(text, selection.launchId);
    const [first] = questions;
    if (first)
      selection.asked = {
        question: first.question,
        questions,
        at: new Date().toISOString(),
        turn: selection.record.id ?? randomUUID(),
      };
  };
}

/** The panel shows the agent's questions as plain words, without the lines' marker. */
export function plainAsk(text: string): string {
  return plainLines(text, 'ape-ask', (line) => {
    const asked = question(line);
    if (!asked) return line;
    const words = asked.context ? `${asked.question} ${asked.context}` : asked.question;
    return asked.recommend
      ? askText('ask.recommended', { question: words, answer: asked.recommend })
      : words;
  });
}

/** A turn's end: waiting only when it ended well and asked; anything else clears the question. */
export function endWaiting(chat: Chat, asked: Waiting | undefined, failed: boolean): void {
  if (asked && !failed) chat.waiting = asked;
  else delete chat.waiting;
}
