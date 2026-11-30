import type { ChildProcess } from 'node:child_process';
import type { Chat } from '@buffcore/contracts/workbench';
import type { stopTree } from '../runner.ts';
import { stopChild } from './agent-process.ts';
import { WORKTREE_INSTALL_TIMEOUT_MS } from './install.ts';
import { inTree } from './permissions.ts';
import { type ChatAdapter, jsonLine, object } from './prompt.ts';
import { type ChatStore, message } from './store.ts';
import { lineLocale, lineText } from './stream-text.ts';
import { LOST_TURN } from './turn-state.ts';

const SANDBOX_NOTICE_MS = 30_000;

/** Bound startup until Codex requests its first command. */
export function watchCodexIdle(
  child: ChildProcess,
  adapter: ChatAdapter,
  chat: Chat,
  store: ChatStore,
  stopped: () => boolean,
  stop: typeof stopTree,
) {
  let expired = false;
  let startup = true;
  const running = () => startup && !stopped() && child.exitCode === null && !child.signalCode;
  const preparing =
    process.platform === 'win32' && inTree(chat.work)
      ? setTimeout(() => {
          if (!running()) return;
          try {
            message(chat, 'system', lineText('chat.lines.codexPreparing'), 'codex');
            store.checkpoint(chat);
          } catch {
            /* A failed checkpoint must leave the timeout running. */
          }
        }, SANDBOX_NOTICE_MS).unref()
      : undefined;
  let timeout: NodeJS.Timeout | undefined = setTimeout(() => {
    if (!timeout || !running()) return;
    expired = true;
    ready();
    const time = new Intl.NumberFormat(lineLocale(), {
      style: 'unit',
      unit: 'minute',
      unitDisplay: 'long',
    }).format(WORKTREE_INSTALL_TIMEOUT_MS / 60_000);
    try {
      message(chat, 'system', lineText('chat.lines.codexIdle', { time }), 'codex');
      store.checkpoint(chat);
    } catch {
      /* A full disk must not keep a silent turn running. */
    } finally {
      // The normal close and recovery path keeps the worktree held until the process exits.
      void Promise.resolve(stopChild(child, stop, true)).catch(() => {});
    }
  }, WORKTREE_INSTALL_TIMEOUT_MS).unref();
  const activity = () => timeout?.refresh();
  function clearCutoff() {
    clearTimeout(timeout);
    timeout = undefined;
    child.stdout?.off('data', activity);
  }
  function ready() {
    startup = false;
    clearTimeout(preparing);
    clearCutoff();
  }
  child.stdout?.on('data', activity);
  return {
    adapter: {
      ...adapter,
      parse(line: string) {
        if (startup) {
          const event = jsonLine(line);
          const command = object(event.item).type === 'command_execution';
          if (
            event.type === 'turn.completed' ||
            event.type === 'turn.failed' ||
            (event.type === 'item.completed' && command)
          )
            ready();
          else if (event.type === 'item.started' && command) clearCutoff();
        }
        return adapter.parse(line);
      },
    },
    close() {
      ready();
      if (expired) return { ...LOST_TURN, idle: true as const };
    },
  };
}
