import type { ChildProcess } from 'node:child_process';
import type { Chat } from '@buffcore/contracts/workbench';
import { stopTree } from '../runner.ts';
import { agentProcess, rememberProcess, stopChild, stopProcesses } from './agent-process.ts';
import {
  currentFacts,
  factsSupported,
  processState,
  sameProcess,
  studioFacts,
  type TurnProcess,
} from './process-facts.ts';
import { chatError, chatErrorMessage, t } from './prompt.ts';
import { type ChatStore, message } from './store.ts';
import { workingTree } from './worktree.ts';

export function clearTurnProcess(store: ChatStore, id: string): void {
  try {
    store.clearProcess(id);
  } catch {
    /* A later read retries cleanup. */
  }
}

function interrupted(store: ChatStore, chat: Chat, restarted = false): Chat {
  chat.state = 'failed';
  message(chat, 'system', t(restarted ? 'chat.restarted' : 'chat.interrupted'));
  store.saveRetry(chat);
  clearTurnProcess(store, chat.id);
  return chat;
}

/** Always re-prove an agent immediately before signalling it, bypassing the poll cache. */
async function stopRecorded(
  store: ChatStore,
  id: string,
  record: TurnProcess,
  stop: typeof stopTree,
) {
  let current = await currentFacts(record, true);
  if (current === undefined) return undefined;
  if (sameProcess(current, record)) {
    const latest = store.process(id);
    if (!latest || latest === 'unreadable' || !sameProcess(latest, record)) return undefined;
    record.stopping = true;
    store.recordProcess(id, record);
    await stopProcesses(record, stop);
    current = await currentFacts(record, true);
    if (current === undefined || sameProcess(current, record)) return undefined;
  }
  return record.stopping === true && current === null;
}

export async function recoverRecorded(
  store: ChatStore,
  id: string,
  record: TurnProcess,
  stop: typeof stopTree,
): Promise<void> {
  const owner = await processState(record.owner);
  if (owner !== 'gone') return;
  const restarted = await stopRecorded(store, id, record, stop);
  if (restarted === undefined) return;
  const latest = store.process(id);
  const chat = store.get(id);
  if (chat?.state === 'running' && latest && latest !== 'unreadable' && sameProcess(latest, record))
    interrupted(store, chat, restarted);
}

const recovering = new WeakMap<ChatStore, Map<string, Promise<void>>>();
/** Reads return immediately; one background recovery per chat completes the stored status. */
export function recoverTurn(store: ChatStore, chat: Chat, stop = stopTree): Chat {
  if (chat.state !== 'running') return chat;
  const record = store.process(chat.id);
  if (record === 'unreadable') return chat;
  if (!record) return interrupted(store, chat);
  let pending = recovering.get(store);
  if (!pending) {
    pending = new Map();
    recovering.set(store, pending);
  }
  if (!pending.has(chat.id)) {
    const tasks = pending;
    const task = recoverRecorded(store, chat.id, record, stop)
      .catch(() => {})
      .finally(() => tasks.delete(chat.id));
    pending.set(chat.id, task);
  }
  return chat;
}

/** The chat whose recorded turn holds a tree, and whether that turn is known to be running. */
export async function treeHolder(
  store: ChatStore,
  root: string,
  tree: string,
): Promise<{ id: string; known: boolean } | undefined> {
  if (!factsSupported()) return;
  for (const chat of store.all()) {
    if (workingTree(root, chat) !== tree) continue;
    const record = store.process(chat.id);
    if (record === 'unreadable') return { id: chat.id, known: false };
    if (!record) continue;
    const [owner, agent] = await Promise.all([processState(record.owner), processState(record)]);
    if (agent === 'alive') return { id: chat.id, known: true };
    // A live studio's running turn is known even while one agent query is unknown (as in recovery).
    if (owner === 'unknown' || agent === 'unknown')
      return { id: chat.id, known: owner === 'alive' && chat.state === 'running' };
  }
}

export async function treeBusy(store: ChatStore, root: string, tree: string): Promise<boolean> {
  return (await treeHolder(store, root, tree)) !== undefined;
}

/** Why a tree is busy: a running turn, or a record the studio can't read, with today's way out. */
export async function busyError(store: ChatStore, root: string, tree: string): Promise<Error> {
  const holder = await treeHolder(store, root, tree);
  return holder && !holder.known
    ? chatError('chat.held', { id: holder.id })
    : chatError('chat.busy');
}

export async function forgetUnprovenTurn(
  store: ChatStore,
  id: string,
  _stop: typeof stopTree,
  confirm = false,
): Promise<'confirm' | undefined> {
  let chat = store.get(id);
  let record = store.process(id);
  if (!chat) return;
  if (record === 'unreadable') {
    if (!confirm) return 'confirm';
    record = store.process(id);
    if (record === 'unreadable') return forgetConfirmed(store, id, record, confirm);
  }
  if (record) {
    const [owner, agent] = await Promise.all([processState(record.owner), processState(record)]);
    chat = latestTurn(store, id, record);
    if (!chat) return;
    if ((owner === 'alive' && chat.state === 'running') || agent === 'alive') return;
    if (agent === 'unknown' && owner !== 'alive')
      return forgetConfirmed(store, id, record, confirm);
    if (owner === 'unknown' || agent === 'unknown') return;
  }
  chat = latestTurn(store, id, record);
  if (!chat) return;
  if (chat.state === 'running') interrupted(store, chat);
  else clearTurnProcess(store, id);
}

type StoredProcess = ReturnType<ChatStore['process']>;

/** No asynchronous decision may clear a replacement record or overwrite a newer chat. */
function latestTurn(store: ChatStore, id: string, record: StoredProcess): Chat | null {
  const latest = store.process(id);
  if (record && record !== 'unreadable') {
    if (
      !latest ||
      latest === 'unreadable' ||
      !sameProcess(latest, record) ||
      !sameProcess(latest.owner, record.owner)
    )
      return null;
  } else if (latest !== record) return null;
  return store.get(id);
}

function forgetConfirmed(
  store: ChatStore,
  id: string,
  record: StoredProcess,
  confirm: boolean,
): 'confirm' | undefined {
  if (!confirm) return 'confirm';
  const chat = latestTurn(store, id, record);
  if (!chat) return;
  store.clearProcess(chat.id);
  chat.state = 'failed';
  message(chat, 'system', t('chat.processForgotten'));
  store.saveRetry(chat);
}

export async function recordTurn(
  store: ChatStore,
  chat: Chat,
  child: ChildProcess,
  stop = stopTree,
): Promise<boolean> {
  try {
    if (!child.pid || !factsSupported()) return true;
    const [agent, owner] = await Promise.all([agentProcess(child), studioFacts()]);
    if (agent === null) return true;
    if (!agent || !owner) throw chatError('chat.processUnknown');
    if (!agent.shell && (child.exitCode !== null || child.signalCode)) return true;
    const record = { ...agent, owner };
    rememberProcess(child, record);
    store.recordProcess(chat.id, record);
    return true;
  } catch (error) {
    await stopChild(child, stop, true);
    message(chat, 'system', chatErrorMessage(error));
    store.checkpoint(chat);
    return false;
  }
}
