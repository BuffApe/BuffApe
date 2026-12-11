// The agent's first read of the files a person brought: its opening message in the brief's chat,
// written under three headings (## Understood, ## Conflicts, ## Missing; the planning prompt asks
// for them), each point ending with its source files in backticks. The Brief page shows it; the
// chat shows a pointer instead. Its questions are ask lines, asked only in the "Your turn" card. An
// opening written before that keeps its Questions section in the chat, under the pointer: those
// were never asked in the card. The words are the agent's and the file names come from the
// person's files: both are shown as text, never markup.
import type { Chat } from '@buffcore/contracts/workbench';
import type { T } from '@buffcore/i18n';

export interface FirstReadLine {
  text: string;
  sources: string[];
}
export interface FirstRead {
  understood: FirstReadLine[];
  conflicts: FirstReadLine[];
  missing: FirstReadLine[];
  /** An older opening's Questions section: listed in the chat only, never on the Brief page. */
  questions: FirstReadLine[];
}
type Part = keyof FirstRead;

const HEADINGS: Record<string, Part> = {
  understood: 'understood',
  conflicts: 'conflicts',
  missing: 'missing',
  questions: 'questions',
};
const MAX_LINES = 30;

const SEPARATORS = new Set([',', ';', ':', '—', '–', '(', '-']);
const space = (char: string | undefined) => char !== undefined && char.trim() === '';
const separator = (char: string | undefined) =>
  char !== undefined && (space(char) || SEPARATORS.has(char));

/**
 * The text without the separators left at its end once its file names are gone (" — ", " (", a
 * ")" after them), in one pass from the end: no pattern that could backtrack over a long run.
 */
function trimSeparators(text: string): string {
  let end = text.length;
  while (space(text[end - 1])) end--;
  const close = text[end - 1] === ')' ? end - 1 : end;
  let start = close;
  while (start > 0 && separator(text[start - 1])) start--;
  // A ")" goes only with the separators before it, as in "text ( )"; "(see a)" keeps its own.
  if (start < close) return text.slice(0, start);
  while (end > 0 && separator(text[end - 1])) end--;
  return text.slice(0, end);
}

function point(body: string): FirstReadLine {
  const sources = [...body.matchAll(/`([^`\n]{1,500})`/g)].map((match) => match[1] as string);
  const text = trimSeparators(body.replace(/`[^`\n]{1,500}`/g, ' '))
    .replace(/\(\s*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { text, sources: [...new Set(sources)] };
}

/** The parts of a first read, or undefined when the text is not one. */
export function parseFirstRead(text: string): FirstRead | undefined {
  const read: FirstRead = { understood: [], conflicts: [], missing: [], questions: [] };
  const seen = new Set<Part>();
  let part: Part | undefined;
  for (const line of text.split(/\r?\n/)) {
    // One quantifier before the end (`[\s#]*$`), never two that could share a long run.
    const heading = /^\s{0,3}#{1,6}\s+(\w+)[\s#]*$/.exec(line);
    if (heading) {
      part = HEADINGS[(heading[1] as string).toLowerCase()];
      if (part) seen.add(part);
      continue;
    }
    const bullet = /^\s*(?:[-*•]|\d{1,2}[.)])\s+(.+)$/.exec(line);
    if (!part || !bullet || read[part].length >= MAX_LINES) continue;
    const found = point(bullet[1] as string);
    if (found.text) read[part].push(found);
  }
  // What it understood and what conflicts or is missing: a message that merely uses a heading is
  // not one.
  return seen.has('understood') && (seen.has('conflicts') || seen.has('missing'))
    ? read
    : undefined;
}

/** The first read in the brief's chat: its first agent message that is one. */
export function firstReadOf(chat?: Pick<Chat, 'page' | 'change' | 'messages'>) {
  if (chat?.page !== 'brief' || chat.change) return undefined;
  for (const [at, message] of chat.messages.entries()) {
    if (message.from !== 'agent') continue;
    const read = parseFirstRead(message.text);
    if (read) return { at, read };
  }
  return undefined;
}

/** The brief's chat with its first read replaced by a pointer to the Brief page. */
export function withReadPointer<C extends Pick<Chat, 'page' | 'change' | 'messages'>>(
  chat: C,
  t: T,
): C {
  const found = firstReadOf(chat);
  if (!found) return chat;
  // An older opening's questions were never asked in the card: they stay here, once.
  const { questions } = found.read;
  const text = questions.length
    ? [
        t('studio.files.read.pointerOlder'),
        ...questions.map((line, at) => `${at + 1}. ${line.text}`),
      ].join('\n')
    : t('studio.files.read.pointer');
  const messages = chat.messages.map((message, at) =>
    at === found.at ? { ...message, text } : message,
  );
  return { ...chat, messages };
}
