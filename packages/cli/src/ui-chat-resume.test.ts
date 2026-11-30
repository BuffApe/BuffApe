import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { join, resolve, sep } from 'node:path';
import type { Chat } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { scrubLaunchIds } from './commands/ui/chat/launch-ids.ts';
import { chatRoutes } from './commands/ui/chat/routes.ts';
import { ChatStore, message } from './commands/ui/chat/store.ts';
import { choiceEngine } from './test/choice-engine.ts';

const sandbox = resolve('.ape/sp5-resume');
const marker = 'No deferred tool marker found in the resumed session';
// Exact stderr emitted by Claude Code's print path (including its explanatory suffix).
const stderr = `Error: ${marker}. Either the session was not deferred, the marker is stale (tool already ran), or it exceeds the tail-scan window. Provide a prompt to continue the conversation.\n`;
const note = 'The earlier session could not be resumed, so this reply started a new one.';
beforeAll(() => mkdir(sandbox, { recursive: true }));
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  await rm(sandbox, { force: true, recursive: true, maxRetries: 10, retryDelay: 100 });
});

type Fixture = Awaited<ReturnType<typeof fixture>>;
async function fixture() {
  return choiceEngine(
    sandbox,
    { default: 'claude', model: { design: 'auto', tests: 'sonnet' }, effort: { design: 'auto' } },
    [
      { id: 'claude', state: 'ready', version: '2.1.41' },
      { id: 'codex', state: 'ready', version: '0.167.0' },
      { id: 'opencode', state: 'ready', version: '1.0.0' },
    ],
  );
}
function emit(child: ChildProcess | undefined, event: unknown) {
  child?.stdout?.emit('data', Buffer.from(`${JSON.stringify(event)}\n`));
}
async function endStream(stream: ChildProcess['stdout']) {
  if (!stream) throw new Error('missing fixture stream');
  const ended = once(stream, 'end');
  stream.push(null);
  await ended;
  const closed = once(stream, 'close');
  stream.destroy();
  await closed;
}
async function closeStreams(
  child: ChildProcess,
  code: number | null,
  signal: NodeJS.Signals | null = null,
) {
  await Promise.all([endStream(child.stdout), endStream(child.stderr)]);
  child.emit('close', code, signal);
}
async function drain(child: ChildProcess, code: number) {
  child.emit('exit', code, null);
  await closeStreams(child, code);
}
async function ended(f: Fixture, success = true, session_id?: string) {
  if (success) emit(f.children.at(-1), { type: 'result', is_error: false, session_id });
  await drain(f.children.at(-1) as ChildProcess, success ? 0 : 1);
  await vi.waitFor(() => expect(f.engine.get(f.chat.id)?.state).not.toBe('running'));
}
async function resume(f: Fixture, text: string) {
  const chat = f.engine.get(f.chat.id) as Chat;
  chat.session = 'old-session';
  f.engine.store.saveRetry(chat);
  await f.engine.send(chat.id, text);
  expect(f.start.mock.calls.at(-1)?.[0].args).toEqual(
    expect.arrayContaining(['--resume', 'old-session']),
  );
  return f.children.at(-1) as ChildProcess;
}
function stored(f: Fixture) {
  return new ChatStore(f.root).get(f.chat.id) as Chat;
}
async function failedWithoutRetry(f: Fixture) {
  await vi.waitFor(() =>
    expect(stored(f).state === 'failed' || f.start.mock.calls.length > 1).toBe(true),
  );
  expect(f.start).toHaveBeenCalledOnce();
  expect(stored(f).state).toBe('failed');
}
async function recover(f: Fixture, source: 'stderr' | 'lowercase' | 'event' | 'result' = 'stderr') {
  const chat = f.engine.get(f.chat.id) as Chat;
  message(chat, 'you', 'Earlier question');
  message(chat, 'agent', 'Earlier answer');
  f.engine.store.saveRetry(chat);
  const launches = f.start.mock.calls.length;
  const child = await resume(f, 'Continue the work');
  const original = structuredClone(f.engine.get(chat.id)?.messages.findLast((m) => m.turn)?.turn);
  const originalId = f.launchId();
  await vi.waitFor(() => expect(f.inputs).toHaveLength(launches + 1));
  expect(f.inputs.at(-1)).not.toContain('Earlier answer');
  if (source === 'stderr' || source === 'lowercase') {
    if (source === 'lowercase') emit(child, { type: 'system', subtype: 'init' });
    const raw = (source === 'lowercase' ? stderr.toLowerCase() : stderr).replace('\n', '\r\n');
    f.children.at(-1)?.stderr?.emit('data', Buffer.from(raw.slice(0, 35)));
    f.children.at(-1)?.stderr?.emit('data', Buffer.from(raw.slice(35)));
  } else if (source === 'event') {
    emit(child, { type: 'system', subtype: 'init', session_id: 'old-session' });
    emit(child, { type: 'result', is_error: true, errors: [marker.toLowerCase()] });
  } else {
    emit(f.children.at(-1), { type: 'result', is_error: true, result: `Error: ${marker}` });
  }
  await drain(child, 1);
  await vi.waitFor(() => expect(f.start).toHaveBeenCalledTimes(launches + 2));
  await vi.waitFor(() => expect(f.inputs).toHaveLength(launches + 2));
  expect(f.start.mock.calls.at(-1)?.[0].args).not.toContain('--resume');
  expect(f.start.mock.calls.at(-1)?.[0].args).not.toContain('old-session');
  const freshId = f.launchId();
  expect(freshId).toMatch(/^ape-[a-f0-9]{32}$/);
  expect(freshId).not.toBe(originalId);
  const prompt = f.inputs.at(-1) as string;
  expect(prompt).toContain('Earlier question');
  expect(prompt).toContain('Earlier answer');
  expect(prompt).toContain('Continue the work');
  expect(prompt).not.toContain(marker);
  expect(f.engine.get(chat.id)?.messages.filter((m) => m.from === 'you')).toHaveLength(2);
  expect(f.engine.get(chat.id)?.messages.some((m) => m.tool)).toBe(false);
  return { original, originalId, freshId };
}

describe('resume recovery', { timeout: 60_000 }, () => {
  it.each([
    ['en', 'lowercase', note],
    [
      'es',
      'event',
      'No se pudo continuar la sesión anterior, así que esta respuesta inició una nueva.',
    ],
  ] as const)(
    'recovers an early Claude resume failure (%s, %s) with independent records',
    async (locale, source, sentence) => {
      vi.stubEnv('LC_ALL', locale);
      const f = await fixture();
      try {
        const { original, originalId } = await recover(f, source);
        const current = f.engine.get(f.chat.id) as Chat;
        const notice = current.messages.find((m) => m.text === sentence);
        expect(notice?.from).toBe('system');
        expect(notice?.turn).toMatchObject({ agent: 'claude', started: true });
        expect(notice?.turn?.id).not.toBe(original?.id);
        expect(current.messages.filter((m) => m.turn)).toHaveLength(2);
        expect(current.messages.find((m) => m.from === 'you' && m.turn)?.turn).toEqual(original);
        f.text(`ape-choice: turn=${originalId} model=sonnet effort=high`, 'claude');
        expect(notice?.turn?.model.source).toBe('unreported');
        f.text('ape-choice: model=sonnet effort=high', 'claude');
        expect(notice?.turn?.model.used).toBe('sonnet');
        expect(current.messages.find((m) => m.from === 'you' && m.turn)?.turn).toEqual(original);
        await ended(f, true, 'new-session');
        const stored = new ChatStore(f.root).get(f.chat.id) as Chat;
        expect(stored.state).toBe('idle');
        expect(stored.session).toBe('new-session');
        expect(stored.messages.filter((m) => m.text === sentence)).toHaveLength(1);
        expect(stored.messages.filter((m) => m.turn).map((m) => m.turn)).toEqual(
          current.messages.filter((m) => m.turn).map((m) => m.turn),
        );
        const raw = await readFile(join(f.root, '.ape/chats', f.chat.id, 'events.jsonl'), 'utf8');
        expect(raw).toBe(scrubLaunchIds(raw));
        expect(JSON.stringify(stored)).toBe(scrubLaunchIds(JSON.stringify(stored)));
        expect(JSON.stringify(stored)).not.toContain('Either the session was not deferred');
      } finally {
        await f.close();
      }
    },
  );

  it.each([
    [marker, `The agent stopped: ${marker}`],
    ['Not logged in', 'Claude Code is not signed in; sign in through its CLI and try again.'],
  ])('surfaces the fresh launch failure once: %s', async (error, failure) => {
    vi.stubEnv('LC_ALL', 'en');
    const f = await fixture();
    try {
      const { original } = await recover(f);
      const during = stored(f).session;
      emit(f.children.at(-1), {
        type: 'result',
        is_error: true,
        errors: [error],
        session_id: 'failed-session',
      });
      await ended(f, false);
      const saved = stored(f);
      expect(f.start).toHaveBeenCalledTimes(2);
      expect(saved.state).toBe('failed');
      expect([during, saved.session]).toEqual(['old-session', 'old-session']);
      expect(saved.messages.filter((m) => m.text === note)).toHaveLength(1);
      expect(saved.messages.filter((m) => m.text === failure)).toHaveLength(1);
      expect(saved.messages.filter((m) => m.turn)).toHaveLength(2);
      expect(saved.messages.find((m) => m.turn)?.turn).toEqual(original);
      expect(saved.messages.at(-1)?.end?.failed).toBe(true);
    } finally {
      await f.close();
    }
  });

  it('keeps the saved session after Stop during the fresh attempt', async () => {
    const f = await fixture();
    try {
      await recover(f);
      emit(f.children.at(-1), { type: 'result', is_error: false, session_id: 'stopped-session' });
      const during = stored(f).session;
      await f.engine.stop(f.chat.id);
      await ended(f, false);
      expect(f.start).toHaveBeenCalledTimes(2);
      expect(stored(f).state).toBe('idle');
      expect([during, stored(f).session]).toEqual(['old-session', 'old-session']);
    } finally {
      await f.close();
    }
  });

  it('keeps the saved session when a failed resumed result reports another one', async () => {
    const f = await fixture();
    try {
      const child = await resume(f, 'Continue');
      emit(child, {
        type: 'result',
        is_error: true,
        errors: ['Permission denied'],
        session_id: 'failed-session',
      });
      const during = stored(f).session;
      await ended(f, false);
      expect(f.start).toHaveBeenCalledOnce();
      expect(stored(f).state).toBe('failed');
      expect([during, stored(f).session]).toEqual(['old-session', 'old-session']);
    } finally {
      await f.close();
    }
  });

  it.each([
    {
      name: 'a rejected rate-limit event',
      event: { type: 'rate_limit_event', rate_limit_info: { status: 'rejected' } },
    },
    { name: 'a limited rate-limit event', event: { type: 'rate_limit_event', status: 'limited' } },
    { name: 'a permission denial on stderr', diagnostic: 'Permission denied\n' },
    { name: 'an authentication error on stdout', stdout: 'Authentication failed\n' },
    { name: 'an additional error in the same result', result: 'Permission denied' },
    {
      name: 'a diagnostic beyond the stderr cap',
      diagnostic: `Permission denied\n${' '.repeat(64 * 1024)}${stderr}`,
    },
  ])(
    'fails without retry with $name alongside the marker',
    async ({ event, diagnostic, stdout, result }) => {
      const f = await fixture();
      try {
        const child = await resume(f, 'Continue');
        if (event) emit(child, event);
        if (stdout) child.stdout?.emit('data', Buffer.from(stdout));
        if (diagnostic) child.stderr?.emit('data', Buffer.from(diagnostic));
        emit(child, { type: 'result', is_error: true, errors: [marker], result });
        await drain(child, 1);
        await failedWithoutRetry(f);
      } finally {
        await f.close();
      }
    },
  );

  it.each([
    { type: 'tool_use', name: 'Read', id: 'call' },
    { type: 'tool_progress', tool_use_id: 'call', tool_name: 'Read', elapsed_time_seconds: 1 },
    { type: 'tool_use_summary', preceding_tool_use_ids: ['call'], summary: 'Read a file' },
    { type: 'tool_result', tool_use_id: 'call', content: 'File content' },
    { type: 'stream_event', event: { type: 'message_start' } },
    { type: 'system', subtype: 'status', status: 'compacting' },
    { type: 'unrecognized_event' },
  ])('fails without retry after $type ($subtype)', async (event) => {
    const f = await fixture();
    try {
      const child = await resume(f, 'Continue');
      emit(child, event);
      emit(child, { type: 'result', is_error: true, errors: [marker] });
      await drain(child, 1);
      await failedWithoutRetry(f);
    } finally {
      await f.close();
    }
  });

  it.each(['stdout', 'stderr'] as const)(
    'fails without retry when %s remains open after exit',
    async (open) => {
      const f = await fixture();
      try {
        const child = await resume(f, 'Continue');
        const endedStream = child[open === 'stdout' ? 'stderr' : 'stdout'];
        child.stderr?.emit('data', Buffer.from(stderr));
        await endStream(endedStream);
        child.emit('exit', 1, null);
        await failedWithoutRetry(f);
      } finally {
        await f.close();
      }
    },
  );

  it('fails without retry when SIGTERM follows the marker', async () => {
    const f = await fixture();
    try {
      const child = await resume(f, 'Continue');
      child.stderr?.emit('data', Buffer.from(stderr));
      child.emit('exit', null, 'SIGTERM');
      await closeStreams(child, null, 'SIGTERM');
      await failedWithoutRetry(f);
    } finally {
      await f.close();
    }
  });

  it('fails without retry when init reaches stdout after exit', async () => {
    const f = await fixture();
    try {
      const child = await resume(f, 'Continue');
      child.emit('exit', 1, null);
      emit(child, { type: 'system', subtype: 'init', session_id: 'old-session' });
      child.stderr?.emit('data', Buffer.from(stderr));
      await closeStreams(child, 1);
      await failedWithoutRetry(f);
    } finally {
      await f.close();
    }
  });

  it('fails without retry when init follows the stderr marker before exit', async () => {
    const f = await fixture();
    try {
      const child = await resume(f, 'Continue');
      child.stderr?.emit('data', Buffer.from(stderr));
      emit(child, { type: 'system', subtype: 'init' });
      await drain(child, 1);
      await failedWithoutRetry(f);
    } finally {
      await f.close();
    }
  });

  it('shows assistant output received after exit and before the streams close', async () => {
    const f = await fixture();
    try {
      const child = await resume(f, 'Continue');
      child.stderr?.emit('data', Buffer.from(stderr));
      child.emit('exit', 1, null);
      await new Promise<void>((resolve) => setImmediate(resolve));
      emit(child, {
        type: 'assistant',
        message: { content: [{ type: 'text', text: 'Late reply' }] },
      });
      expect(stored(f).messages).toContainEqual(
        expect.objectContaining({ from: 'agent', text: 'Late reply' }),
      );
      await closeStreams(child, 1);
      await failedWithoutRetry(f);
      expect(stored(f).messages.at(-1)?.end?.failed).toBe(true);
    } finally {
      await f.close();
    }
  });

  it('keeps the accepted question exactly once when 13 comments arrive during relaunch', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const f = await fixture();
    try {
      const question = 'The accepted question';
      const child = await resume(f, question);
      const route = chatRoutes(f.engine).find(({ path }) => path === '/api/chats/:id/comments');
      if (!route) throw new Error('missing comments route');
      emit(child, { type: 'result', is_error: true, errors: [marker] });
      await drain(child, 1);
      const comments = await Promise.all(
        Array.from({ length: 13 }, (_, i) =>
          route.handle({
            req: {} as IncomingMessage,
            params: { id: f.chat.id },
            body: async () => ({ text: `Comment ${i + 1}` }),
          }),
        ),
      );
      expect(comments.map(({ status }) => status)).toEqual(Array(13).fill(202));
      await vi.waitFor(() => expect(f.inputs).toHaveLength(2));
      const conversation = f.inputs[1]
        ?.split('\n')
        .find((line) => line.startsWith('Conversation: '));
      const history = JSON.parse(conversation?.slice('Conversation: '.length) ?? '[]');
      expect(history).toHaveLength(12);
      expect(history.filter(({ text }: { text: string }) => text === question)).toEqual([
        { from: 'you', text: question },
      ]);
      expect(stored(f).messages.find(({ text }) => text === note)?.turn?.started).toBe(true);
    } finally {
      await f.close();
    }
  });

  it('resumes the replacement session on the next follow-up without another notice', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const f = await fixture();
    try {
      await writeFile(join(f.root, 'plan', 'brief.md'), '# Brief\n\n## Audience\n\nReaders.\n');
      await recover(f, 'result');
      expect(f.inputs[1]).toContain('"brief":{"state":"saved","count":1,"sections":["Audience"]}');
      await ended(f, true, 'replacement-session');

      await f.engine.send(f.chat.id, 'The next question');
      expect(f.start.mock.calls[2]?.[0].args).toEqual(
        expect.arrayContaining(['--resume', 'replacement-session']),
      );
      await vi.waitFor(() => expect(f.inputs).toHaveLength(3));
      expect(f.inputs[2]).toContain('The next question');
      expect(f.inputs[2]).not.toContain('Continue the work');
      await ended(f, true, 'replacement-session');
      const stored = new ChatStore(f.root).get(f.chat.id) as Chat;
      expect(stored.state).toBe('idle');
      expect(f.start).toHaveBeenCalledTimes(3);
      expect(stored.messages.filter((m) => m.text === note)).toHaveLength(1);
    } finally {
      await f.close();
    }
  });

  it('hands a signed-out resumed turn to the default agent without a fresh retry', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const f = await fixture();
    try {
      await f.save({ default: 'codex', work: { design: 'claude' } });
      const child = await resume(f, 'Continue');
      child.stderr?.emit('data', Buffer.from('Not logged in'));
      await drain(child, 1);
      await vi.waitFor(() => expect(f.inputs).toHaveLength(2));

      expect(f.start).toHaveBeenCalledTimes(2);
      expect(f.start.mock.calls.map((call) => call[2]?.agent)).toEqual(['claude', 'codex']);
      expect(f.start.mock.calls[1]?.[0].args).not.toContain('old-session');
      expect(stored(f).messages.some((m) => m.text === note)).toBe(false);
      await f.done();
    } finally {
      await f.close();
    }
  });

  it('does not retry a different resume failure even with another agent ready', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const f = await fixture();
    try {
      await f.save({ default: 'codex', work: { design: 'claude' } });
      const child = await resume(f, 'Continue');
      emit(child, { type: 'error', message: 'A different resume failure' });
      await drain(child, 1);
      await failedWithoutRetry(f);
      expect(stored(f).messages.some((m) => m.text === note)).toBe(false);
    } finally {
      await f.close();
    }
  });

  it.each([false, true])(
    'fails without retry when the marker accompanies another error (%s)',
    async (markerLast) => {
      vi.stubEnv('LC_ALL', 'en');
      const f = await fixture();
      try {
        const child = await resume(f, 'Continue');
        const error = { type: 'error', message: marker };
        const failure = { type: 'error', message: 'Not logged in' };
        emit(child, markerLast ? failure : error);
        emit(child, markerLast ? error : failure);
        await drain(child, 1);
        await failedWithoutRetry(f);
      } finally {
        await f.close();
      }
    },
  );

  it('keeps the session reported by an ordinary fresh failure', async () => {
    const f = await fixture();
    try {
      await f.engine.send(f.chat.id, 'Start the work');
      emit(f.children[0], {
        type: 'result',
        is_error: true,
        errors: ['Turn limit reached'],
        session_id: 'agent-session',
      });
      await ended(f, false);
      expect(f.engine.store.get(f.chat.id)?.session).toBe('agent-session');
    } finally {
      await f.close();
    }
  });

  it('recovers the allowed signal but leaves other messages, adapters and output unchanged', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const f = await fixture();
    try {
      const variants = [
        { name: 'text before stderr', output: 'text' },
        { name: 'thinking before event', output: 'thinking', event: true },
        { name: 'tool before stderr', output: 'tool_use' },
        {
          name: 'completed tool before stderr',
          outputEvent: {
            type: 'user',
            message: { content: [{ type: 'tool_result', tool_use_id: 'prior-call' }] },
          },
        },
        {
          name: 'partial assistant text before error',
          event: true,
          outputEvent: {
            type: 'stream_event',
            event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Started' } },
          },
        },
        { name: 'event then output', output: 'text', after: true, event: true },
        { name: 'fresh stderr', fresh: true },
        { name: 'fresh event', fresh: true, event: true },
        { name: 'unrelated stderr', error: 'A different resume failure' },
        { name: 'unrelated event', error: 'A different resume failure', event: true },
        { name: 'prefix', error: `Quoted error: ${marker}` },
        { name: 'suffix', error: `${marker}; a different problem`, event: true },
        { name: 'plain stdout', stdout: true },
        { name: 'wrong adapter stderr', agent: 'codex' as const },
        { name: 'wrong adapter event', agent: 'opencode' as const, event: true },
      ];
      for (const variant of variants) {
        const agent = variant.agent ?? 'claude';
        await f.save({ default: agent, model: {}, effort: {} });
        const chat = f.engine.get(f.chat.id) as Chat;
        chat.agent = agent;
        if (variant.fresh) delete chat.session;
        else chat.session = 'old-session';
        f.engine.store.saveRetry(chat);
        const before = chat.messages.length;
        const launches = f.start.mock.calls.length + 1;
        await f.engine.send(chat.id, variant.name);
        const child = f.children.at(-1);
        const output = () =>
          emit(child, {
            type: 'assistant',
            message: {
              content: [
                { type: variant.output, text: 'Started', name: 'Read', input: { path: 'file' } },
              ],
            },
          });
        if (variant.output && !variant.after) output();
        if (variant.outputEvent) emit(child, variant.outputEvent);
        if (variant.event)
          emit(child, {
            type: 'error',
            message: variant.error ?? marker,
            error: { message: variant.error ?? marker },
          });
        else
          child?.[variant.stdout ? 'stdout' : 'stderr']?.emit(
            'data',
            Buffer.from(variant.error ?? stderr),
          );
        if (variant.after) output();
        await ended(f, false);
        const stored = new ChatStore(f.root).get(chat.id) as Chat;
        expect(f.start, variant.name).toHaveBeenCalledTimes(launches);
        expect(stored.state, variant.name).toBe('failed');
        expect(
          stored.messages.slice(before).some((m) => m.text === note),
          variant.name,
        ).toBe(false);
        expect(stored.messages.at(-1)?.end?.failed, variant.name).toBe(true);
        if (variant.error)
          expect(stored.messages.at(-2)?.detail, variant.name).toContain(variant.error);
      }
    } finally {
      await f.close();
    }
  });
});
