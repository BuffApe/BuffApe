import type { Chat, TurnFact } from '@buffcore/contracts/workbench';

const clip = (text: string) => text.slice(0, 400);

/**
 * The latest turn's fact, read only from the stored record (never a clock or a guess): running
 * while the stored state says a run is in flight (its end line is written before autopilot's last
 * steps, so the fact stays running until the run really ends; a studio that lost the run repairs
 * the state when it reads the chat), otherwise how it ended. A comment never starts a turn;
 * nothing is returned before any turn has run.
 */
export function turnFact(chat: Chat): TurnFact | undefined {
  const start = chat.messages.findLastIndex((m) => m.from === 'you' && !m.comment);
  if (start < 0) return;
  const after = chat.messages.slice(start + 1);
  const end = after.findLast((m) => m.end);
  const startedAt = chat.messages[start]?.at;
  const startedAgent = after.some((m) => m.from === 'agent' || m.tool);
  const retried = after.some((m) => m.retry) || undefined;
  if (chat.state === 'running') return { state: 'running', startedAt, startedAgent, retried };
  if (!end && chat.state === 'idle') return;
  const how = end?.end?.stopped ? 'stopped' : !end || end.end?.failed ? 'failed' : 'finished';
  const reason = after.findLast((m) => m.from === 'system' && !m.end)?.text;
  const last = after.findLast((m) => m.from === 'agent' && !m.tool)?.text;
  return {
    state: 'ended',
    how,
    ...(how !== 'finished' && reason ? { reason: clip(reason) } : {}),
    ...(last ? { lastMessage: clip(last) } : {}),
    startedAt,
    ...(end ? { endedAt: end.at } : {}),
    startedAgent,
    retried,
  };
}

/** A chat as the studio serves it: the stored record plus its turn's fact. */
export function withTurn(chat: Chat, turn = turnFact(chat)): Chat {
  return turn ? { ...chat, turn } : chat;
}

/** A chat in the list: who it is, its stored state and its turn's fact. */
export function chatSummary(chat: Chat, turn = turnFact(chat)) {
  return {
    id: chat.id,
    title: chat.title,
    state: chat.state,
    agent: chat.agent,
    ...(chat.change ? { change: chat.change } : {}),
    // The chat's step, and how many of the agent's questions still wait for the person.
    ...(chat.page.length <= 40 ? { page: chat.page } : {}),
    ...(chat.waiting ? { openQuestions: chat.waiting.questions?.length || 1 } : {}),
    ...(turn ? { turn } : {}),
  };
}
