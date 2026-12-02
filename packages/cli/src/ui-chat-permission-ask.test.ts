import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { request, type Server } from 'node:http';
import { join, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import {
  ChatEngine,
  chatRoutes,
  createUiServer,
  listenLocal,
  pageScript,
  Runner,
  type SignIn,
  Stack,
  type UiIdentity,
} from '@buffcore/cli/workbench';
import { type Chat, chatSchema, type Viewer } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { type AskTurn, askCard, askPerson } from './commands/ui/chat/permission-ask.ts';
import { openPermissionChannel } from './commands/ui/chat/permission-channel.ts';
import { claudeRules } from './commands/ui/chat/permissions.ts';
import { keepStepRules, stepRules, storableRule } from './commands/ui/chat/step-rules.ts';
import type { Active } from './commands/ui/chat/turn-state.ts';

mkdirSync('.ape', { recursive: true });
const sandbox = realpathSync(mkdtempSync(resolve('.ape/permission-ask-')));
const servers: Server[] = [];
const builder: Viewer = { name: 'Bo Builder', role: 'builder', rights: ['build', 'comment'] };
const settingsPerson: Viewer = { name: 'Sam Settings', role: 'builder', rights: ['settings'] };
const tool = fileURLToPath(new URL('./commands/ui/chat/permission-tool.ts', import.meta.url));
const piped = 'pnpm ape prototype snapshot --scene x | grep ok';

afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
});
afterAll(() => {
  if (!sandbox.startsWith(`${resolve('.ape')}${sep}permission-ask-`)) throw new Error('Unexpected');
  rmSync(sandbox, { recursive: true, force: true });
});

/** A studio with one running design turn whose launch can ask; no agent process runs. */
async function studio({ hosted = false } = {}) {
  const root = mkdtempSync(join(sandbox, 'product-'));
  let identity: UiIdentity | null = { viewer: settingsPerson };
  const signIn = vi.fn<SignIn>(async () => identity);
  const engine = new ChatEngine(root, { detect: async () => [{ id: 'claude', state: 'ready' }] });
  const chat = engine.store.create({ work: 'design', page: 'prototype' }, 'claude');
  chat.state = 'running';
  const turn: AskTurn = {
    chat,
    folder: root,
    allowed: claudeRules('design'),
    product: root,
    save: () => engine.store.checkpoint(chat),
  };
  engine.active.set(root, { chat, tree: root, asks: turn } as unknown as Active);
  const server = createUiServer({
    product: 'Fixture',
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    runner: new Runner(root),
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
    token: 'run-token',
    script: () => pageScript(root),
    ...(hosted ? { signIn } : {}),
    routes: chatRoutes(engine),
  });
  servers.push(server);
  const port = await listenLocal(server, 0);
  const call = (body: unknown, headers: Record<string, string | undefined> = {}, id = chat.id) =>
    new Promise<{ status: number; body: Record<string, unknown> }>((done, fail) => {
      const req = request(
        `http://127.0.0.1:${port}/api/chats/${id}/permission`,
        {
          method: 'POST',
          headers: Object.fromEntries(
            Object.entries({
              'x-ape-token': 'run-token',
              origin: `http://127.0.0.1:${port}`,
              ...headers,
            }).filter(([, value]) => value !== undefined),
          ) as Record<string, string>,
        },
        (res) => {
          let text = '';
          res.on('data', (chunk) => {
            text += chunk;
          });
          res.on('end', () => done({ status: res.statusCode ?? 0, body: JSON.parse(text) }));
        },
      );
      req.on('error', fail);
      req.end(JSON.stringify(body));
    });
  const closed = new AbortController();
  const ask = (command: string, name = 'Bash') =>
    askPerson(turn, { tool: name, input: { command } }, closed.signal);
  const card = async () => {
    await vi.waitFor(() => expect(chat.asking).toBeDefined());
    return chat.asking as NonNullable<Chat['asking']>;
  };
  const settingsFile = join(root, '.claude', 'settings.local.json');
  return {
    root,
    engine,
    chat,
    turn,
    call,
    ask,
    card,
    closed,
    settingsFile,
    setIdentity: (next: UiIdentity | null) => {
      identity = next;
    },
  };
}

describe('the card a paused turn shows', () => {
  const turn = { folder: resolve('/work/product'), allowed: claudeRules('design') };

  it('names the parts outside the step list, and keeps exactly those for Always allow', () => {
    expect(askCard({ tool: 'Bash', input: { command: piped } }, turn)).toMatchObject({
      command: piped,
      parts: ['grep'],
      inside: ['pnpm ape prototype snapshot --scene x'],
      rules: ['Bash(grep ok)'],
    });
    expect(askCard({ tool: 'Bash', input: { command: 'pnpm format' } }, turn).rules).toEqual([]);
    expect(askCard({ tool: 'Bash', input: { command: 'node a.mjs' } }, turn).rules).toEqual([
      'Bash(node a.mjs)',
    ]);
  });

  it('offers only Allow once for a download, a file tool, or a command no rule can name', () => {
    for (const input of [
      { tool: 'Bash', input: { command: 'curl https://example.test' } },
      { tool: 'Edit', input: { file_path: '/elsewhere/a.ts' } },
      { tool: 'Bash', input: { command: 'echo "%PATH%"' } },
    ])
      expect(askCard(input, turn).rules, JSON.stringify(input)).toEqual([]);
  });

  it("never keeps a wildcard: Claude Code's `*` and `:*` would allow more than the card showed", async () => {
    for (const command of ['rm -rf dist/*', 'node *', 'ls:*', 'ls -la:*'])
      expect(askCard({ tool: 'Bash', input: { command } }, turn).rules, command).toEqual([]);
    for (const rule of ['Bash(rm -rf dist/*)', 'Bash(node *)', 'Bash(ls:*)', 'PowerShell(gci *)'])
      expect(storableRule(rule), rule).toBe(false);
    expect(storableRule('Bash(node a.mjs)')).toBe(true);
    await expect(keepStepRules(sandbox, 'design', ['Bash(ls:*)'])).rejects.toThrow('rule');
  });

  it('keeps a redirection with its command, and offers once only for a here-document', () => {
    expect(askCard({ tool: 'Bash', input: { command: 'pnpm test 2>&1' } }, turn).rules).toEqual([
      'Bash(pnpm test 2>&1)',
    ]);
    const heredoc = "cat > notes.md <<'EOF'\nhello\nEOF";
    expect(askCard({ tool: 'Bash', input: { command: heredoc } }, turn).rules).toEqual([]);
  });

  it("stores text the chat's contract always takes: parts cut short, never empty", () => {
    const long = `cat > a.json <<EOF\n{"k":"${'x'.repeat(400)}"}\nEOF`;
    for (const command of [long, `${'y'.repeat(404)} --flag`, '""', ''.padEnd(2100, 'z')]) {
      const card = askCard({ tool: 'Bash', input: { command } }, turn);
      const asking = { id: randomUUID(), tool: 'Bash', command: card.command, parts: card.parts };
      const parsed = chatSchema.shape.asking.safeParse({ ...asking, at: new Date().toISOString() });
      expect(parsed.success, command.slice(0, 40)).toBe(true);
      expect(card.parts.every((part) => part.length <= 300 && part.length > 0)).toBe(true);
    }
    const cut = askCard({ tool: 'Bash', input: { command: 'y'.repeat(404) } }, turn);
    expect(cut.parts[0]).toBe(`${'y'.repeat(299)}…`);
    expect(askCard({ tool: '', input: {} }, turn).command).toBe('?');
    expect(askCard({ tool: 'Bash', input: { command: '""' } }, turn).parts).toEqual(['?']);
  });
});

describe('POST /api/chats/:id/permission', () => {
  it('Allow once lets the turn go on, and the chat records it', async () => {
    const s = await studio();
    const asked = s.ask('node scripts/tidy.mjs');
    const card = await s.card();
    expect(card).toMatchObject({ tool: 'Bash', command: 'node scripts/tidy.mjs', parts: ['node'] });
    expect(await s.call({ id: card.id, answer: 'once' })).toEqual({
      status: 200,
      body: { ok: true },
    });
    expect(await asked).toEqual({ allow: true });
    expect(s.chat.asking).toBeUndefined();
    expect(s.chat.messages.at(-1)?.text).toContain('Allowed once: node scripts/tidy.mjs');
    expect(stepRules(s.root, 'design')).toEqual([]);
  });

  it("Don't allow tells the agent which part was refused and what to run alone", async () => {
    const s = await studio();
    const asked = s.ask(piped);
    const card = await s.card();
    expect((await s.call({ id: card.id, answer: 'deny' })).status).toBe(200);
    expect(await asked).toEqual({
      allow: false,
      message: '`grep` is not allowed here; run `pnpm ape prototype snapshot --scene x` alone.',
    });
  });

  it('Always allow keeps the rule for this step only, every other setting kept', async () => {
    const s = await studio();
    mkdirSync(join(s.root, '.claude'));
    writeFileSync(
      s.settingsFile,
      JSON.stringify({ permissions: { additionalDirectories: ['x'] } }),
    );
    const asked = s.ask(piped);
    const card = await s.card();
    expect((await s.call({ id: card.id, answer: 'always' })).status).toBe(200);
    expect(await asked).toEqual({ allow: true });
    expect(JSON.parse(readFileSync(s.settingsFile, 'utf8'))).toEqual({
      permissions: { additionalDirectories: ['x'] },
      apeStepAllow: { design: ['Bash(grep ok)'] },
    });
    expect(stepRules(s.root, 'design')).toEqual(['Bash(grep ok)']);
    expect(stepRules(s.root, 'coding')).toEqual([]);
  });

  it('Always allow holds within the running launch: the same command does not ask again', async () => {
    const s = await studio();
    const first = s.ask('node scripts/tidy.mjs');
    const card = await s.card();
    expect((await s.call({ id: card.id, answer: 'always' })).status).toBe(200);
    expect(await first).toEqual({ allow: true });
    const lines = s.chat.messages.length;
    expect(await s.ask('node scripts/tidy.mjs')).toEqual({ allow: true });
    expect(s.chat.asking).toBeUndefined();
    expect(s.chat.messages.length).toBe(lines);
    // Another command, or the same one with a limit, still asks.
    const other = s.ask('node scripts/other.mjs');
    const next = await s.card();
    expect(next.command).toBe('node scripts/other.mjs');
    expect((await s.call({ id: next.id, answer: 'deny' })).status).toBe(200);
    expect((await other).allow).toBe(false);
  });

  it('a long card is saved and read back with the chat', async () => {
    const s = await studio();
    const asked = s.ask(`${'y'.repeat(404)} --flag`);
    const card = await s.card();
    expect(card.once).toBe(true);
    expect(card.parts[0]).toHaveLength(300);
    const stored = s.engine.store.get(s.chat.id);
    expect(stored?.asking?.id).toBe(card.id);
    expect((await s.call({ id: card.id, answer: 'deny' })).status).toBe(200);
    await asked;
  });

  it('a stored card that breaks the contract leaves the chat readable, without the card', async () => {
    const s = await studio();
    const file = join(s.engine.store.folder(s.chat.id), 'chat.json');
    s.engine.store.save(s.chat);
    const record = JSON.parse(readFileSync(file, 'utf8'));
    record.asking = {
      id: randomUUID(),
      tool: 'Bash',
      command: '',
      parts: ['x'.repeat(404)],
      at: '?',
    };
    writeFileSync(file, JSON.stringify(record));
    const read = s.engine.store.get(s.chat.id);
    expect(read?.id).toBe(s.chat.id);
    expect(read?.asking).toBeUndefined();
    expect(s.engine.store.all().map((chat) => chat.id)).toContain(s.chat.id);
  });

  it('refuses Always allow on a card that offers only Allow once', async () => {
    const s = await studio();
    const asked = s.ask('curl https://example.test');
    const card = await s.card();
    expect(card.once).toBe(true);
    expect((await s.call({ id: card.id, answer: 'always' })).status).toBe(409);
    expect(s.chat.asking?.id).toBe(card.id);
    expect((await s.call({ id: card.id, answer: 'deny' })).status).toBe(200);
    expect((await asked).message).toContain('`curl https://example.test` downloads');
  });

  it('a command the limits could not vouch for asks once only, and says what its text mentions', async () => {
    const s = await studio();
    const asked = s.ask("rg -n 'git push' docs");
    const card = await s.card();
    expect(card).toMatchObject({ once: true, unsure: { why: 'mention', mention: 'git push' } });
    expect(chatSchema.shape.asking.safeParse(card).success).toBe(true);
    expect((await s.call({ id: card.id, answer: 'always' })).status).toBe(409);
    expect((await s.call({ id: card.id, answer: 'deny' })).status).toBe(200);
    expect((await asked).message).toContain('mentions `git push`');
  });

  it('refuses a forged answer: another card, another chat, or a card that has ended', async () => {
    const s = await studio();
    const asked = s.ask('node x.mjs');
    const card = await s.card();
    const forged = '00000000-0000-4000-8000-000000000000';
    expect((await s.call({ id: forged, answer: 'once' })).status).toBe(409);
    expect((await s.call({ id: card.id, answer: 'once' }, {}, 'other-chat')).status).toBe(409);
    expect((await s.call({ id: card.id, answer: 'maybe' })).status).toBe(400);
    expect((await s.call({ id: card.id, answer: 'once', rules: ['Bash(rm -rf /)'] })).status).toBe(
      400,
    );
    expect(s.chat.asking?.id).toBe(card.id);
    s.closed.abort();
    expect((await asked).message).toContain('Nobody answered in time');
    expect((await s.call({ id: card.id, answer: 'once' })).status).toBe(409);
    expect(() => readFileSync(s.settingsFile)).toThrow();
  });

  it('refuses a request without the run token or the studio page Origin', async () => {
    const s = await studio();
    void s.ask('node x.mjs');
    const card = await s.card();
    for (const headers of [
      { 'x-ape-token': undefined },
      { 'x-ape-token': 'guess' },
      { origin: undefined },
      { origin: 'http://evil.test' },
    ])
      expect((await s.call({ id: card.id, answer: 'always' }, headers)).status).toBe(403);
    expect(s.chat.asking?.id).toBe(card.id);
    s.closed.abort();
  });

  it('on a hosted studio, only a person with the settings right answers', async () => {
    const s = await studio({ hosted: true });
    void s.ask('node x.mjs');
    const card = await s.card();
    s.setIdentity({ viewer: builder });
    expect((await s.call({ id: card.id, answer: 'once' })).status).toBe(403);
    s.setIdentity(null);
    expect((await s.call({ id: card.id, answer: 'once' })).status).toBe(401);
    s.setIdentity({ viewer: settingsPerson });
    expect((await s.call({ id: card.id, answer: 'once' })).status).toBe(200);
  });
});

describe('the permission tool, run as Claude runs it', () => {
  it('hands the call to the studio over the launch channel and returns the answer', async () => {
    const s = await studio();
    const channel = openPermissionChannel((call) => askPerson(s.turn, call, s.closed.signal));
    const child = spawn(process.execPath, [tool, channel.path], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const replies = createInterface({ input: child.stdout });
    const next = () =>
      new Promise<Record<string, unknown>>((done) =>
        replies.once('line', (line) => done(JSON.parse(line))),
      );
    const rpc = (message: unknown) => child.stdin.write(`${JSON.stringify(message)}\n`);
    try {
      rpc({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-06-18' },
      });
      expect(await next()).toMatchObject({ id: 1, result: { capabilities: { tools: {} } } });
      rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
      expect(await next()).toMatchObject({ result: { tools: [{ name: 'ask' }] } });
      const input = { command: 'node x.mjs', description: 'Tidy' };
      rpc({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'ask', arguments: { tool_name: 'Bash', input, tool_use_id: 't1' } },
      });
      const allowed = next();
      const card = await s.card();
      expect((await s.call({ id: card.id, answer: 'once' })).status).toBe(200);
      const reply = (await allowed) as { result: { content: { text: string }[] } };
      expect(JSON.parse(reply.result.content[0]?.text ?? '')).toEqual({
        behavior: 'allow',
        updatedInput: input,
      });
      rpc({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'ask', arguments: { tool_name: 'Bash', input: { command: piped } } },
      });
      const refused = next();
      const second = await s.card();
      expect((await s.call({ id: second.id, answer: 'deny' })).status).toBe(200);
      const denial = (await refused) as { result: { content: { text: string }[] } };
      expect(JSON.parse(denial.result.content[0]?.text ?? '')).toEqual({
        behavior: 'deny',
        message: '`grep` is not allowed here; run `pnpm ape prototype snapshot --scene x` alone.',
      });
      // A closed launch answers nothing: the tool refuses rather than allows.
      channel.close();
      rpc({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'ask', arguments: { tool_name: 'Bash', input: { command: 'node y' } } },
      });
      const late = (await next()) as { result: { content: { text: string }[] } };
      expect(JSON.parse(late.result.content[0]?.text ?? '')).toMatchObject({ behavior: 'deny' });
    } finally {
      child.kill();
      channel.close();
      s.closed.abort();
    }
  });
});
