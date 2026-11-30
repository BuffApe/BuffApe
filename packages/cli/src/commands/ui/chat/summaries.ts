// The chat list the studio serves, read without re-reading what has not changed (HOT93): a chat
// is read and parsed only when its file's size or time changed, a few at a time and never on a
// request (the studio's facts refresh calls this). A summary is small; a chat that is running
// keeps its record only so its owner can be checked again on each refresh.
import { existsSync, readdirSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Chat, TurnFact } from '@buffcore/contracts/workbench';
import { chatIdSchema } from '@buffcore/contracts/workbench';
import { type ChatStore, InvalidChat, plainPath } from './store.ts';
import { chatSummary, turnFact } from './turn-fact.ts';
import { liveTurnFact } from './turn-owner.ts';

export interface ChatEntry {
  id: string;
  summary: Omit<ReturnType<typeof chatSummary>, 'turn'>;
  /** The turn as stored, and as it reads when nothing holds it any more. */
  stored: TurnFact | undefined;
  live: TurnFact | undefined;
}

interface Seen {
  key: string;
  entry: ChatEntry;
  /** Only a running chat: its turn's owner is asked again on each refresh. */
  running?: Chat;
}

export class ChatSummaries {
  private seen = new Map<string, Seen>();
  /** Files read (parsed) so far: a test counts what a poll costs. */
  reads = 0;

  private readonly root: string;
  private readonly store: ChatStore;

  constructor(root: string, store: ChatStore) {
    this.root = root;
    this.store = store;
  }

  private async entryOf(id: string, chat: Chat): Promise<{ entry: ChatEntry; running?: Chat }> {
    const { turn: _turn, ...summary } = chatSummary(chat, undefined);
    const stored = turnFact(chat);
    const live =
      chat.state === 'running' ? await liveTurnFact(this.store, this.root, chat) : stored;
    return {
      entry: { id, summary, stored, live },
      ...(chat.state === 'running' ? { running: chat } : {}),
    };
  }

  async read(): Promise<ChatEntry[]> {
    const folder = this.store.folder();
    if (!existsSync(folder)) {
      this.seen.clear();
      return [];
    }
    const ids = readdirSync(folder).filter((id) => chatIdSchema.safeParse(id).success);
    const next = new Map<string, Seen>();
    const entries: ChatEntry[] = [];
    for (const id of ids) {
      try {
        if (this.store.unsaved(id)) {
          // A checkpoint waiting for its save is read as the store reads it, and not remembered.
          const chat = this.store.get(id);
          if (chat) entries.push((await this.entryOf(id, chat)).entry);
          continue;
        }
        const file = plainPath(join(this.store.folder(id), 'chat.json'));
        const info = await stat(file);
        const key = `${info.mtimeMs}:${info.size}`;
        const known = this.seen.get(id);
        if (known?.key === key && !known.running) {
          next.set(id, known);
          entries.push(known.entry);
          continue;
        }
        if (!(known?.key === key && known.running)) this.reads++;
        const chat =
          known?.key === key && known.running
            ? known.running
            : this.store.parse(id, await readFile(file, 'utf8'));
        const made = await this.entryOf(id, chat);
        next.set(id, { key, ...made });
        entries.push(made.entry);
      } catch (error) {
        if (error instanceof InvalidChat) continue;
        const code = (error as NodeJS.ErrnoException).code;
        if (code === 'ENOENT' || code === 'ENOTDIR') continue;
        throw error;
      }
    }
    this.seen = next;
    return entries;
  }
}
