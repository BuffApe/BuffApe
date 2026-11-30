import type { Chat } from '@buffcore/contracts/workbench';
import en from '../studio/i18n/questions.en.ts';
import es from '../studio/i18n/questions.es.json' with { type: 'json' };
import { questionKey } from './questions.ts';

export type QuestionChoice = {
  question: string;
  number: number;
  status: 'pending' | 'failed' | 'delegated';
  answer?: string;
  agent?: Chat['agent'];
};

/** Read only the complete localized request envelope, including its numbered question. */
function readRequest(text: string) {
  for (const words of [en, es]) {
    const [prefix = '', suffix = ''] = words['studio.questions.request'].split('{question}');
    if (!text.startsWith(prefix) || !text.endsWith(suffix)) continue;
    const payload = text.slice(prefix.length, text.length - suffix.length);
    const [lead = '', rest = ''] = words['studio.questions.numbered'].split('{number}');
    const [separator = ''] = rest.split('{question}');
    if (!payload.startsWith(lead)) continue;
    const cut = payload.indexOf(separator, lead.length);
    const digits = payload.slice(lead.length, cut);
    const number = Number(digits);
    const question = payload.slice(cut + separator.length);
    if (cut < 0 || !/^[1-9]\d*$/.test(digits) || !Number.isSafeInteger(number) || !question.trim())
      continue;
    return { question, number };
  }
}

function resultOf(chat: Chat, turn: Chat['messages'], last: boolean, sending: boolean) {
  const end = turn.findLast((message) => message.end)?.end;
  const replies = turn.filter(
    (message) =>
      message.from === 'agent' && !message.tool && !message.permission && message.text.trim(),
  );
  const answer = replies.map((message) => message.text.trim()).join('\n\n');
  if (end && !end.failed && answer)
    return {
      status: 'delegated' as const,
      answer,
      agent: replies.at(-1)?.agent ?? chat.agent,
    };
  return {
    status:
      !end && last && (chat.state === 'running' || sending)
        ? ('pending' as const)
        : ('failed' as const),
  };
}

/** The transcript is the only saved state; a new render or remount reads the same facts. */
export function transcriptChoices(chat: Chat, sending = false): Record<string, QuestionChoice> {
  const choices: Record<string, QuestionChoice> = {};
  if (chat.page !== 'brief') return choices;
  let question: ReturnType<typeof readRequest>;
  let turn: Chat['messages'] = [];
  const finish = (last: boolean) => {
    if (question)
      choices[questionKey(question.question, question.number)] = {
        ...question,
        ...resultOf(chat, turn, last, sending),
      };
  };
  for (const message of chat.messages) {
    if (message.from === 'you') {
      finish(false);
      question = readRequest(message.text);
      turn = [];
    } else if (question) turn.push(message);
  }
  // A later matching request replaces the earlier turn for that numbered question.
  finish(true);
  return choices;
}
