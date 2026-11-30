import type { Chat, TurnFact } from '@buffcore/contracts/workbench';
import { type Liveness, processState } from './process-facts.ts';
import { t } from './prompt.ts';
import type { ChatStore } from './store.ts';
import { type LockedStudio, lockedStudio, readLockedStudio } from './studio-lock.ts';
import { turnFact } from './turn-fact.ts';

export interface OwnerChecks {
  state?: typeof processState;
  studio?: (root: string) => Promise<Liveness>;
  machine?: (root: string) => Promise<LockedStudio['machine']>;
}

/**
 * Does anything still hold this turn? Its recorded studio (a proven identity: the same instance,
 * not a later one that reused the pid) or its recorded agent is alive; with no process record
 * (the turn is starting), the studio holding the product's lock is. Only "both gone, on this
 * machine" is gone: a query that cannot prove it, a record that cannot be read, or a lock from
 * another host, boot or pid namespace (so the pids may simply live elsewhere) is unknown.
 * Read-only: nothing is signalled, stopped or written.
 */
export async function turnOwner(
  store: ChatStore,
  root: string,
  chat: Chat,
  {
    state = processState,
    studio = lockedStudio,
    machine = async (at) => (await readLockedStudio(at)).machine,
  }: OwnerChecks = {},
): Promise<Liveness> {
  const record = store.process(chat.id);
  if (record === 'unreadable' || record === undefined) return 'unknown';
  if (record === null) return studio(root);
  const owner = await state(record.owner);
  if (owner === 'alive') return 'alive';
  const agent = await state(record);
  if (agent === 'alive') return 'alive';
  if (owner !== 'gone' || agent !== 'gone') return 'unknown';
  return (await machine(root)) === 'other' ? 'unknown' : 'gone';
}

/** A turn this studio is running is held by it; no process of it is queried. */
export const holds = (
  engine: { active: ReadonlyMap<string, { chat: { id: string } }> },
  id: string,
): boolean => [...engine.active.values()].some((run) => run.chat.id === id);

/**
 * The latest turn's fact, as turnFact reads it, but a turn nothing holds any more (its studio died
 * and its agent is gone) reads as the studio's own recovery will leave it: failed, with its
 * interrupted sentence and the agent's last message, so the answer never depends on whether a
 * studio has recovered it yet. One whose owner cannot be checked stays running and says so in its
 * reason. Computed on each read, never written.
 */
export async function liveTurnFact(
  store: ChatStore,
  root: string,
  chat: Chat,
  checks?: OwnerChecks,
): Promise<TurnFact | undefined> {
  const fact = turnFact(chat);
  if (fact?.state !== 'running') return fact;
  const owner = await turnOwner(store, root, chat, checks).catch((): Liveness => 'unknown');
  if (owner === 'alive') return fact;
  if (owner === 'unknown') return { ...fact, reason: t('chat.ownerUnknown') };
  const at = chat.messages.at(-1)?.at ?? fact.startedAt ?? '';
  const lost: Chat = {
    ...chat,
    state: 'failed',
    messages: [...chat.messages, { from: 'system', text: t('chat.interrupted'), at }],
  };
  return turnFact(lost);
}
