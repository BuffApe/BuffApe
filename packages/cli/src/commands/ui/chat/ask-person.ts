/**
 * The agent asks the person for decisions on the same private channel as an Auto choice: up to
 * three lines of its own top-level reply, each carrying this launch's id, one question and perhaps
 * the answer it recommends. Only the turn the studio started for this chat knows the id, so no
 * request from outside the turn can make the page wait.
 */
import { randomUUID } from 'node:crypto';
import { type AskedQuestion, type Chat, MAX_QUESTIONS } from '@buffcore/contracts/workbench';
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
const RECOMMEND = '<recommended answer>';
/** A question of at most 500 characters, then ` => ` and a recommendation of at most 120. */
const LONGEST = 700;
const RECOMMENDED = /^(.*\S)\s+=>(?:\s+(.*))?$/;

export function askInstructions(launchId: string): string {
  const line = `ape-ask: turn=${PLACEHOLDER} ${QUESTION} => ${RECOMMEND}`;
  return `${askText('ask.instructions', { line })}\n${askText('ask.launchId', { id: launchId, placeholder: PLACEHOLDER })}\n`;
}

/** One line's question, and its recommendation when it gave a usable one. */
function question(words: string): AskedQuestion | undefined {
  const split = RECOMMENDED.exec(words);
  const asked = (split?.[1] ?? words).trim();
  const recommend = split?.[2]?.trim();
  if (!asked || asked.length > 500 || asked === QUESTION) return;
  return recommend && recommend.length <= 120 && recommend !== RECOMMEND
    ? { question: asked, recommend }
    : { question: asked };
}

/** This launch's questions in the text, in order: at most three; a repeated question counts once. */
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
    return asked?.recommend
      ? askText('ask.recommended', { question: asked.question, answer: asked.recommend })
      : line;
  });
}

/** A turn's end: waiting only when it ended well and asked; anything else clears the question. */
export function endWaiting(chat: Chat, asked: Waiting | undefined, failed: boolean): void {
  if (asked && !failed) chat.waiting = asked;
  else delete chat.waiting;
}
