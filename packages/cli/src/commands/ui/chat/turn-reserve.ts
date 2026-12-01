import type { Chat } from '@buffcore/contracts/workbench';
import { treeBusy } from './orphans.ts';
import { type ChatStore, message } from './store.ts';
import type { Active } from './turn-state.ts';
import { workingTree } from './worktree.ts';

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
    // The person answered: the agent's question no longer waits.
    delete run.chat.waiting;
    run.chat.state = 'running';
    store.saveRetry(run.chat);
    return run;
  } catch (error) {
    active.delete(tree);
    throw error;
  }
}
