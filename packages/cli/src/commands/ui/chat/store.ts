import { randomUUID } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  type AgentId,
  type Attachment,
  type Chat,
  type ChatEvent,
  chatIdSchema,
  type NewChat,
  persistedChatSchema,
  turnChoiceSchema,
} from '@buffcore/contracts/workbench';
import { z } from 'zod';
import { plainAsk } from './ask-person.ts';
import type { ChatImage } from './defs.ts';
import { diagnosticDetail, diagnosticEvent } from './detail.ts';
import { failureSentence } from './failure.ts';
import { plainForYou } from './for-you-lines.ts';
import { scrubLaunchIds } from './launch-ids.ts';
import type { TurnProcess } from './process-facts.ts';
import { t } from './prompt.ts';

export class InvalidChat extends Error {}

const identity = z.object({
  pid: z.number().int().positive().safe(),
  started: z.string().min(1).max(128),
  boot: z.string().min(1).max(128).optional(),
});
const turnProcess = identity.extend({
  owner: identity,
  shell: identity.optional(),
  stopping: z.boolean().optional(),
});

/** No symlinks in chat storage: a chat id never redirects a read outside the product. */
export function plainPath(path: string): string {
  try {
    if (lstatSync(path).isSymbolicLink()) throw new InvalidChat(t('chat.invalid'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return path;
}

/** Small local files, replaced atomically; synchronous writes keep stream events ordered. */
export class ChatStore {
  private readonly root: string;
  private readonly pending = new Map<string, Chat>();
  constructor(root: string) {
    this.root = root;
  }

  folder(id?: string): string {
    if (id !== undefined) chatIdSchema.parse(id);
    const ape = plainPath(join(this.root, '.ape'));
    const chats = plainPath(join(ape, 'chats'));
    return id === undefined ? chats : plainPath(join(chats, id));
  }

  create(body: NewChat, agent: AgentId): Chat {
    const chat: Chat = {
      ...body,
      id: randomUUID(),
      title: body.page || t('chat.title'),
      agent,
      state: 'idle',
      messages: [],
    };
    this.saveRetry(chat);
    writeFileSync(join(this.folder(chat.id), 'events.jsonl'), '', { mode: 0o600 });
    this.forgetWaiting(chat);
    return chat;
  }

  /** A new chat for a step replaces its old one: an old question no longer waits there. */
  private forgetWaiting(fresh: Chat): void {
    for (const old of this.all())
      if (
        old.id !== fresh.id &&
        old.page === fresh.page &&
        old.change === fresh.change &&
        old.waiting
      ) {
        delete old.waiting;
        this.checkpoint(old);
      }
  }

  get(id: string): Chat | null {
    chatIdSchema.parse(id);
    const pending = this.pending.get(id);
    if (pending) {
      this.saveRetry(pending);
      this.pending.delete(id);
      return pending;
    }
    const file = plainPath(join(this.folder(id), 'chat.json'));
    if (!existsSync(file)) return null;
    return this.parse(id, readFileSync(file, 'utf8'));
  }

  /** A stored chat's text as the chat it holds; a record that is not that chat is invalid. */
  parse(id: string, text: string): Chat {
    let record: unknown;
    try {
      record = JSON.parse(scrubLaunchIds(text));
    } catch {
      throw new InvalidChat(t('chat.invalid'));
    }
    let parsed = persistedChatSchema.safeParse(record);
    // A card that no longer fits the contract is stale: the chat stays, without it.
    if (!parsed.success && record && typeof record === 'object' && 'asking' in record) {
      const { asking: _stale, ...rest } = record as Record<string, unknown>;
      parsed = persistedChatSchema.safeParse(rest);
    }
    if (!parsed.success) throw new InvalidChat(t('chat.invalid'));
    const chat: Chat = parsed.data;
    if (chat.id !== id) throw new InvalidChat(t('chat.invalid'));
    return chat;
  }

  /** Whether a checkpoint is waiting for its save: such a chat is read through `get`. */
  unsaved(id: string): boolean {
    return this.pending.has(id);
  }

  all(): Chat[] {
    const folder = this.folder();
    if (!existsSync(folder)) return [];
    return readdirSync(folder)
      .filter((id) => chatIdSchema.safeParse(id).success)
      .flatMap((id) => {
        try {
          return this.get(id) ?? [];
        } catch (error) {
          if (error instanceof InvalidChat) return [];
          if ((error as NodeJS.ErrnoException).code === 'ENOTDIR') return [];
          throw error;
        }
      });
  }

  saveRetry(chat: Chat): void {
    try {
      this.save(chat);
    } catch {
      this.save(chat);
    }
  }

  /** Listener-safe writes; keep unsaved facts for a later API read to retry. */
  checkpoint(chat: Chat): void {
    this.pending.set(chat.id, chat);
    try {
      this.saveRetry(chat);
      this.pending.delete(chat.id);
    } catch {
      /* Retried by get. */
    }
  }

  save(chat: Chat): void {
    for (const entry of chat.messages)
      if (entry.turn !== undefined) turnChoiceSchema.parse(entry.turn);
    const folder = this.folder(chat.id);
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const temp = plainPath(join(folder, 'chat.tmp'));
    writeFileSync(temp, scrubLaunchIds(JSON.stringify(chat)), { mode: 0o600 });
    renameSync(temp, join(folder, 'chat.json'));
  }

  process(id: string): TurnProcess | null | undefined | 'unreadable' {
    let text: string;
    try {
      const file = join(this.folder(id), 'process.json');
      if (!lstatSync(file).isFile()) return undefined;
      text = readFileSync(file, 'utf8');
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (error instanceof InvalidChat || code === 'EISDIR') return undefined;
      return code === 'ENOENT' ? null : 'unreadable';
    }
    try {
      return turnProcess.parse(JSON.parse(text));
    } catch {
      return 'unreadable';
    }
  }

  recordProcess(id: string, record: TurnProcess): void {
    const folder = this.folder(id);
    const temp = plainPath(join(folder, `process.${randomUUID()}.tmp`));
    writeFileSync(temp, JSON.stringify(turnProcess.parse(record)), { flag: 'wx', mode: 0o600 });
    renameSync(temp, plainPath(join(folder, 'process.json')));
  }

  clearProcess(id: string): void {
    const folder = this.folder(id);
    const file = join(folder, 'process.json');
    try {
      unlinkSync(file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      // Move an invalid directory aside without following links or deleting its contents.
      renameSync(file, join(folder, `process.invalid-${randomUUID()}`));
    }
  }

  raw(id: string, line: string): void {
    const file = plainPath(join(this.folder(id), 'events.jsonl'));
    appendFileSync(file, `${diagnosticEvent(scrubLaunchIds(line))}\n`, { mode: 0o600 });
  }

  images(id: string, attachments: readonly Attachment[]): ChatImage[] {
    const images = attachments.filter((item) => item.kind === 'image');
    if (!images.length) return [];
    const folder = plainPath(join(this.folder(id), 'files'));
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    return images.map(({ type, data }) => {
      const extension = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[type];
      const path = join(folder, `${randomUUID()}.${extension}`);
      writeFileSync(path, Buffer.from(data, 'base64'), { flag: 'wx', mode: 0o600 });
      return { path, type };
    });
  }
}

export function message(
  chat: Chat,
  from: Chat['messages'][number]['from'],
  text: string,
  agent?: AgentId,
  detail?: string,
): Chat['messages'][number] {
  const entry = {
    from,
    text: scrubLaunchIds(text),
    at: new Date().toISOString(),
    ...(agent ? { agent } : {}),
    ...(detail ? { detail: diagnosticDetail(scrubLaunchIds(detail)) } : {}),
  };
  chat.messages.push(entry);
  return entry;
}

export function applyEvent(chat: Chat, event: ChatEvent): void {
  switch (event.kind) {
    case 'text':
      message(chat, 'agent', plainForYou(plainAsk(event.text)), chat.agent);
      break;
    case 'tool':
      message(
        chat,
        'agent',
        t('chat.tool', { name: event.name, target: event.target ? ` (${event.target})` : '' }),
        chat.agent,
      );
      break;
    case 'file':
      message(chat, 'agent', t('chat.file', { path: event.path }), chat.agent);
      break;
    case 'error':
      chat.state = 'failed';
      message(
        chat,
        'system',
        failureSentence(chat.agent, event.message, event.signedOut),
        chat.agent,
        event.message,
      );
      break;
    case 'done':
      if (event.session) chat.session = event.session;
      break;
    case 'steps':
      chat.steps = { done: Math.min(event.done, event.total), total: event.total };
      break;
  }
}
