import type { ChildProcess } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import type { Chat, ChatEvent, ChatRefusalReason } from '@buffcore/contracts/workbench';
import { pathText, TURN_DIAGNOSTIC_BYTES, turnDiagnosticTail } from './detail.ts';
import { scrubLaunchIds } from './launch-ids.ts';
import { inTree } from './permissions.ts';
import { type ChatAdapter, failure, safeSession } from './prompt.ts';
import {
  displayPath,
  displayTarget,
  linkedRead,
  outside,
  pathApi,
  relativeTarget,
  siblingFolder,
} from './read-target.ts';
import { ResumeFailure } from './resume-failure.ts';
import { applyEvent, type ChatStore, message } from './store.ts';
import { lineText, refusalText } from './stream-text.ts';

export interface TurnResult {
  code: number;
  done: boolean;
  failed: boolean;
  signedOut: boolean;
  resumed?: boolean;
  session?: string;
  resume?: 'fresh';
  error?: string;
  detail?: string;
  idle?: true;
}
interface Watching {
  child: ChildProcess;
  adapter: ChatAdapter;
  chat: Chat;
  store: ChatStore;
  stopped: () => boolean;
  ended: (result: TurnResult) => void;
  folder: string;
  reported?: (text: string) => void;
  freshRetry?: boolean;
}

type Line = Chat['messages'][number];

class TurnStream {
  private readonly decoder = new StringDecoder('utf8');
  private readonly result: TurnResult = { code: 1, done: false, failed: false, signedOut: false };
  private readonly options: Watching;
  private readonly resume: ResumeFailure;
  private pending = '';
  private stderr = Buffer.alloc(0);
  private exited = false;
  private finished = false;
  private drain: ReturnType<typeof setTimeout> | undefined;
  private readonly calls = new Map<string, Line>();
  private readonly readTargets = new WeakMap<Line, string[]>();
  private readonly written = new Set<string>();
  private readonly permissions: Promise<void>[] = [];

  constructor(options: Watching) {
    this.options = options;
    const resumed = Boolean(options.chat.session) && !options.freshRetry;
    if (resumed) this.result.resumed = true;
    this.resume = new ResumeFailure(options.adapter, resumed);
    const { child } = options;
    child.stdout?.on('data', this.data);
    child.stderr?.on('data', this.errorData);
    child.once('error', (error) => {
      this.appendStderr(Buffer.from(error.message));
      this.finish(127);
    });
    // Child close follows exit and stream closure. EOF also rules out prematurely destroyed pipes.
    child.once('close', (code, signal) => {
      const { stdout, stderr } = child;
      const drained =
        stdout?.readableEnded && stdout.closed && stderr?.readableEnded && stderr.closed;
      this.finish(code, this.exited && drained && typeof code === 'number' && signal === null);
    });
    child.once('exit', (code) => {
      if (this.finished) return;
      this.exited = true;
      this.drain = setTimeout(() => this.finish(code), 100);
      this.drain.unref();
    });
    child.stdin?.on('error', () => {}); // EPIPE is reported by exit/close.
  }

  private line(text: string): void {
    if (!text.trim()) return;
    const { store, chat, adapter } = this.options;
    try {
      store.raw(chat.id, text);
    } catch {
      /* No disk exception escapes a process listener. */
    }
    try {
      const events = adapter.parse(text);
      this.resume.line(text, this.stderr.length === 0);
      const reply = this.options.reported ? adapter.reply?.(text) : undefined;
      if (reply !== undefined) this.options.reported?.(reply);
      const notice = adapter.notice?.(text);
      if (notice) message(chat, 'system', notice);
      if (!events.length && !/^\s*[[{]/.test(text)) {
        this.appendDiagnostic(text);
      }
      for (const raw of events) {
        // Recognition consumed the original reply; every outgoing event is now public text.
        const event: ChatEvent = JSON.parse(scrubLaunchIds(JSON.stringify(raw)));
        if (event.kind === 'error') {
          this.result.failed = true;
          this.result.signedOut ||= event.signedOut === true;
          this.appendDiagnostic(text);
          continue;
        }
        if (event.kind === 'done') {
          if (event.session) safeSession(event.session);
          this.result.done = true;
          if (this.result.resumed || this.options.freshRetry) {
            if (event.session) this.result.session = event.session;
            continue;
          }
        }
        if (event.kind === 'tool' || event.kind === 'refused') this.tool(event);
        else if (event.kind !== 'file') applyEvent(chat, event);
        else this.file(event);
      }
      chat.state = 'running';
      if (events.length || notice) store.checkpoint(chat);
    } catch {
      this.resume.block();
      this.result.failed = true;
    }
  }

  private file(event: Extract<ChatEvent, { kind: 'file' }>): void {
    const target = displayPath(this.options.folder, event.path);
    if (!this.written.has(target)) applyEvent(this.options.chat, { ...event, path: target });
  }

  private tool(event: Extract<ChatEvent, { kind: 'tool' | 'refused' }>): void {
    const { chat, folder } = this.options;
    if (event.kind === 'refused') {
      const call = this.calls.get(event.id);
      // The limits refused a command: the chat shows the limit's card in place of its line.
      if (event.limit && call?.tool?.verb === 'ran') call.tool.limit = event.limit;
      const reason = inTree(chat.work) && !event.limit ? event.reason : undefined;
      if (call) this.refuse(call, reason, !!event.limit);
      return;
    }
    const existing = event.id ? this.calls.get(event.id) : undefined;
    if (existing) {
      if (event.refused) this.refuse(existing);
      return;
    }
    const verb = event.verb ?? 'other';
    const rawTargets = (event.targets ?? [event.target ?? event.name]).slice(0, 50);
    if (!rawTargets.length && chat.agent === 'claude' && inTree(chat.work))
      rawTargets.push(event.name);
    const targets = rawTargets.map((target) => displayTarget(folder, verb, target));
    message(
      chat,
      'system',
      lineText(`chat.lines.${verb}`, { target: targets.join(', ') }),
      chat.agent,
    );
    const call = chat.messages.at(-1) as Line;
    call.tool = { verb, targets };
    if (verb === 'read') this.readTargets.set(call, rawTargets);
    if (verb === 'edit' || verb === 'write') for (const target of targets) this.written.add(target);
    if (event.id) this.calls.set(event.id, call);
    if (event.refused) this.refuse(call);
  }

  /** A call a limit refused offers no folder to allow: no folder lets a limit through. */
  private refuse(call: Line, reason?: ChatRefusalReason, limited = false): void {
    const { folder, adapter } = this.options;
    if (!call.tool || call.tool.refused) return;
    call.tool.refused = true;
    if (reason) {
      call.tool.reason = reason;
      call.text = refusalText(reason, call.tool.verb, call.tool.targets[0] ?? '');
    } else call.text += ` · ${lineText('chat.lines.refused')}`;
    if (reason === 'taskOutput' || limited) return;
    const targets = this.readTargets
      .get(call)
      ?.filter((path) => outside(relativeTarget(folder, path)));
    if (adapter.id !== 'claude' || call.tool.verb !== 'read' || !targets?.length) return;
    this.permissions.push(this.permission(call, targets));
  }

  private async permission(call: Line, targets: string[]): Promise<void> {
    const { chat, folder, store } = this.options;
    const reads = await Promise.all(
      targets.map(async (target) => {
        const [sibling, linked] = await Promise.all([
          siblingFolder(folder, target),
          linkedRead(folder, target),
        ]);
        return { target, sibling: linked === false ? sibling : undefined, linked };
      }),
    );
    const read = reads.find(({ linked }) => !linked);
    if (!read) return;
    const { target, sibling } = read;
    const paths = pathApi(folder);
    const path = sibling ?? pathText(paths.dirname(paths.resolve(folder, target)));
    message(chat, 'system', lineText('chat.lines.permission', { path }), chat.agent);
    const notice = chat.messages.pop() as Line;
    notice.permission = {
      path,
      setting: 'permissions.additionalDirectories',
      file: '.claude/settings.local.json',
    };
    if (sibling)
      notice.detail = JSON.stringify(
        { permissions: { additionalDirectories: [sibling] } },
        null,
        2,
      );
    chat.messages.splice(chat.messages.indexOf(call) + 1, 0, notice);
    store.checkpoint(chat);
  }

  private readonly data = (chunk: Buffer): void => {
    if (this.finished || this.options.stopped()) return;
    if (this.exited) this.resume.block();
    this.pending += this.decoder.write(chunk);
    let end = this.pending.indexOf('\n');
    while (end >= 0) {
      this.line(this.pending.slice(0, end));
      this.pending = this.pending.slice(end + 1);
      end = this.pending.indexOf('\n');
    }
  };

  private readonly errorData = (chunk: Buffer): void => {
    if (!this.finished && !this.options.stopped()) this.appendStderr(chunk);
  };

  private appendStderr(chunk: Buffer): void {
    if (this.stderr.length + chunk.length > TURN_DIAGNOSTIC_BYTES) this.resume.block();
    const tail = chunk.subarray(-TURN_DIAGNOSTIC_BYTES);
    const start = Math.max(0, this.stderr.length + tail.length - TURN_DIAGNOSTIC_BYTES);
    this.stderr = Buffer.concat([this.stderr.subarray(start), tail]);
  }

  private appendDiagnostic(text: string): void {
    this.result.error = turnDiagnosticTail(
      scrubLaunchIds([this.result.error, text].filter(Boolean).join('\n')),
    );
    this.result.detail = turnDiagnosticTail(
      scrubLaunchIds([this.result.detail, text].filter(Boolean).join('\n')),
    );
  }

  private finish(code: number | null, retryEligible = false): void {
    if (this.finished) return;
    this.finished = true;
    clearTimeout(this.drain);
    const { child, chat, store, stopped, ended } = this.options;
    if (!stopped()) this.line(this.pending + this.decoder.end());
    child.stdout?.off('data', this.data);
    child.stdout?.destroy();
    child.stderr?.destroy();
    child.stdin?.destroy();
    this.result.code = code ?? 1;
    const stderr = this.stderr.toString('utf8');
    if (retryEligible && this.resume.canRetry(stderr)) this.result.resume = 'fresh';
    if (stderr) this.appendDiagnostic(stderr);
    const error = failure(this.result.error ?? '');
    this.result.signedOut ||= error.kind === 'error' && error.signedOut === true;
    const complete = () => {
      try {
        ended(this.result);
      } catch {
        store.checkpoint(chat);
      }
    };
    if (this.permissions.length) void Promise.allSettled(this.permissions).then(complete);
    else complete();
  }
}

/** A short drain after exit bounds descendants holding stdout open. Close can finish sooner. */
export function watchTurn(
  child: ChildProcess,
  adapter: ChatAdapter,
  chat: Chat,
  store: ChatStore,
  stopped: () => boolean,
  ended: (result: TurnResult) => void,
  folder = process.cwd(),
  reported?: (text: string) => void,
  freshRetry?: boolean,
): void {
  new TurnStream({ child, adapter, chat, store, stopped, ended, folder, reported, freshRetry });
}
