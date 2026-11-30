import { failureSentence } from './failure.ts';
import { t } from './prompt.ts';
import { message } from './store.ts';
import type { TurnResult } from './stream.ts';
import type { Active } from './turn-state.ts';

/**
 * The agent ended without a word, a call or an error of its own, so it never read the person's
 * message (the retry-once rule covers only an agent the studio never let start). Only Claude's
 * CLI is known to end this way (its 3 s stdin wait): the others print their own failures after
 * reading, so for them the plain failure sentence is the truth.
 */
function neverRead(run: Active, result: TurnResult): boolean {
  return (
    run.chat.agent === 'claude' &&
    result.code !== 0 &&
    !result.done &&
    !result.failed &&
    !result.signedOut &&
    !run.chat.messages
      .slice(run.firstMessage ?? 0)
      .some((m) => m.from === 'agent' || m.tool || m.permission)
  );
}

/** A failed turn's lines: a turn the agent never read says so, then why it failed. */
export function noteFailure(run: Active, result: TurnResult): void {
  const { chat } = run;
  if (neverRead(run, result)) message(chat, 'system', t('chat.unsent')).unsent = true;
  message(
    chat,
    'system',
    failureSentence(chat.agent, result.error ?? '', result.signedOut),
    chat.agent,
    result.detail,
  );
}
