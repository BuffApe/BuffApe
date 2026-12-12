import type { Chat } from '@buffcore/contracts/workbench';
import { treeBusy } from './orphans.ts';
import { type ChatStore, message } from './store.ts';
import type { Active } from './turn-state.ts';
import { workingTree } from './worktree.ts';

/**
 * Chats whose next reserved turn is Autopilot's own fix turn: it answers none of the person's
 * questions, so they keep waiting. Marked right before that send, read synchronously by its reserve.
 */
const keepQuestions = new Set<string>();
/** Marks the chat; the returned cleanup drops a mark no reserve read (a send that failed first). */
export function keepQuestionsFor(id: string): () => void {
  keepQuestions.add(id);
  return () => keepQuestions.delete(id);
}

/** Reserve before awaiting; re-read the chat instead of accepting a caller's old snapshot. */
export async function reserveTurn(
  root: string,
  store: ChatStore,
  active: Map<string, Active>,
  id: string,
  text: string,
  contained: boolean,
  closing: boolean,
  ready?: Promise<void>,
): Promise<Active | false | null> {
  const keep = keepQuestions.delete(id);
  if (closing) return false;
  const before = store.get(id);
  if (!before) return null;
  const tree = workingTree(root, before);
  if (active.has(tree)) return false;
  const run: Active = {
    chat: before,
    tree,
    contained,
    stopped: false,
    fallback: false,
    images: [],
    ...(keep ? { keepQuestions: true } : {}),
  };
  active.set(tree, run);
  try {
    if (ready) await ready;
    if (run.stopped) return run;
    if (await treeBusy(store, root, tree)) {
      active.delete(tree);
      return false;
    }
    run.chat = store.get(id) as Chat;
    run.accepted = message(run.chat, 'you', text);
    // The person answered: the agent's question no longer waits (Autopilot's fix turn answers none).
    if (!keep) delete run.chat.waiting;
    // A new turn's plan starts empty: the bar never shows the last turn's steps.
    delete run.chat.steps;
    run.chat.state = 'running';
    store.saveRetry(run.chat);
    return run;
  } catch (error) {
    active.delete(tree);
    throw error;
  }
}
