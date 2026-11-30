import { t } from './prompt.ts';
import { message } from './store.ts';
import type { Active } from './turn-state.ts';

/**
 * The one place a turn is run again by itself: when it failed before the agent started, which the
 * record shows (the studio stopped an agent it could not identify, before sending it anything, and
 * nothing the agent said or did is recorded for this turn). The marker it leaves in the record
 * means a second failure stays failed, and a studio restart never repeats it. A turn that did any
 * work is never run again.
 */
export function retryStart(run: Active): boolean {
  const turn = run.chat.messages.slice(run.firstMessage ?? 0);
  if (turn.some((m) => m.retry)) return false;
  if (turn.some((m) => m.from === 'agent' || m.tool || m.permission)) return false;
  if (!turn.some((m) => m.from === 'system' && m.text === t('chat.processUnknown'))) return false;
  message(run.chat, 'system', t('chat.retryStart')).retry = true;
  return true;
}
