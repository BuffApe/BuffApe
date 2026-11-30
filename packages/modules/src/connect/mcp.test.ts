// The gate's check for the MCP server: the MCP SDK's client, as Claude or MCP Inspector uses it,
// signs in with OAuth over a real socket (a 401 challenge, both metadata documents, PKCE and the
// console's consent page, the token endpoint from a browser's origin) and acts for its operator:
// only offered tools their roles reach, a read answering, an action waiting with its inbox item,
// the playbooks as prompts. And one action's rules, alike through the console, an API key and MCP.
// Made-up people, IDs and words only.
import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MINIMAL } from '../identity/seeds.ts';
import type { Jar } from '../identity/testing.ts';
import { InboxItem } from '../inbox/entities.ts';
import { createKey } from './api-keys.ts';
import { mcpChallenge } from './oauth-door.ts';
import { type LibraryApp, libraryApp, PLAYBOOK, ran } from './test/library.ts';
import { ADMIN, type Client as OAuthClient, oauthFlow, REDIRECT } from './test/oauth-flow.ts';

const BOOK = '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c4d';
/** MCP Inspector's page: its sign-in runs in a browser. */
const INSPECTOR = 'http://localhost:6274';

/** The text of a tool's answer, read as JSON. */
const json = (result: unknown) =>
  JSON.parse((result as { content: { text: string }[] }).content[0]?.text ?? 'null');

describe('the MCP server, for an MCP SDK client signed in with OAuth', () => {
  let t: LibraryApp;
  let flow: ReturnType<typeof oauthFlow>;
  let registered: OAuthClient;
  let owner: Client;
  let support: Client;
  let ownerCookies: Jar;
  let supportCookies: Jar;
  /** What a browser page could read of the sign-in's answers. */
  const seen: { path: string; cors: string | null }[] = [];

  /** A browser's fetch from MCP Inspector's page: no cookies, its origin on every request. */
  const fromInspector: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set('origin', INSPECTOR);
    const res = await fetch(input, { ...init, headers });
    const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
    seen.push({ path, cors: res.headers.get('access-control-allow-origin') });
    return res;
  };

  /** The client's side of OAuth, kept in memory: the registered client, its code verifier, tokens. */
  function provider(): OAuthClientProvider & { sentTo?: URL } {
    let verifier = '';
    let tokens: OAuthTokens | undefined;
    const kept: OAuthClientProvider & { sentTo?: URL } = {
      redirectUrl: REDIRECT,
      clientMetadata: { redirect_uris: [REDIRECT], client_name: 'Claude' },
      state: () => 'state-mcp',
      clientInformation: () => ({ client_id: registered.id, client_secret: registered.secret }),
      tokens: () => tokens,
      saveTokens: (saved) => {
        tokens = saved;
      },
      redirectToAuthorization: (url) => {
        kept.sentTo = url;
      },
      saveCodeVerifier: (saved) => {
        verifier = saved;
      },
      codeVerifier: () => verifier,
    };
    return kept;
  }

  /** Connect as the person signed in with `cookies`, allowing the client on the console's page. */
  async function connect(cookies: Jar): Promise<Client> {
    const auth = provider();
    const transport = () =>
      new StreamableHTTPClientTransport(new URL(`${t.api}/mcp`), {
        authProvider: auth,
        fetch: fromInspector,
      });
    const first = transport();
    await expect(new Client({ name: 'test', version: '1.0.0' }).connect(first)).rejects.toThrow(
      UnauthorizedError,
    );
    // The browser: the authorization endpoint, the console's page, back to the client.
    const sentTo = auth.sentTo ?? new URL('about:blank');
    expect(sentTo.searchParams.get('code_challenge_method')).toBe('S256');
    expect(sentTo.searchParams.get('resource')).toBe(`${t.api}/mcp`);
    const start = await flow.authorize(cookies, Object.fromEntries(sentTo.searchParams));
    let back = String(start.headers.location);
    if (back.startsWith(ADMIN)) back = (await flow.consent(cookies, back)).json().url;
    await first.finishAuth(new URL(back).searchParams.get('code') ?? '');
    const client = new Client({ name: 'test', version: '1.0.0' });
    await client.connect(transport());
    return client;
  }

  /** The member, made a support operator with two-step sign-in, freshly signed in. */
  async function supportOperator(): Promise<Jar> {
    const { email, password, id } = MINIMAL.member;
    await t.app.orm.em
      .fork()
      .execute(
        "insert into operators (user_id, roles, status, created_at) values (?, '{support}', 'active', now())",
        [id],
      );
    const totpUri = await flow.enableTwoFactor(await flow.signIn(email, password), password);
    return flow.signIn(email, password, totpUri);
  }

  beforeAll(async () => {
    t = await libraryApp();
    flow = oauthFlow(t);
    const signedIn = await flow.owner();
    ownerCookies = signedIn.cookies;
    registered = await flow.register(signedIn.cookies);
    owner = await connect(signedIn.cookies);
    supportCookies = await supportOperator();
    support = await connect(supportCookies);
  }, 60_000);
  afterAll(async () => {
    await owner?.close();
    await support?.close();
    await t?.close();
  });
  beforeEach(() => {
    ran.length = 0;
  });

  it('finds how to sign in from the 401, and signs in from a browser’s origin', async () => {
    const res = await fetch(`${t.api}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toBe(mcpChallenge(t.app));
    expect(((await res.json()) as { code: string }).code).toBe('unauthenticated');

    // The documents and the token endpoint answered the page; the MCP server too.
    for (const path of [
      '/.well-known/oauth-protected-resource/mcp',
      '/.well-known/oauth-authorization-server/v1/auth',
      '/v1/auth/oauth2/token',
      '/mcp',
    ]) {
      const answers = seen.filter((s) => s.path === path);
      expect(answers.length, path).toBeGreaterThan(0);
      for (const answer of answers) expect(answer.cors, path).toBe('*');
    }
  });

  it('takes only an MCP client’s token: a session is challenged, and there is no stream to open', async () => {
    const withSession = await t.server.inject({
      method: 'POST',
      url: '/mcp',
      headers: { cookie: ownerCookies.header(), accept: 'application/json, text/event-stream' },
      payload: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    });
    expect(withSession.statusCode).toBe(401);
    expect(withSession.headers['www-authenticate']).toBe(mcpChallenge(t.app));
  });

  it('lists only offered tools, described as their routes are', async () => {
    const { tools } = await owner.listTools();
    const offered = t.app.modules.flatMap((m) =>
      (m.routes ?? []).filter((b) => b.route.mcp).map((b) => `${m.key}_${b.route.name}`),
    );
    // The Owner reaches every offered route; nothing else is a tool.
    expect(tools.map((tool) => tool.name).sort()).toEqual(offered.sort());
    expect(offered).not.toContain('library_burn_book');
    expect(offered).not.toContain('connect_create_client');

    const lend = tools.find((tool) => tool.name === 'library_lend_book');
    expect(lend?.description).toMatch(/^Lend a book to a reader\. .*waits for a person/);
    expect(lend?.annotations).toEqual({ readOnlyHint: false });
    expect(lend?.inputSchema).toMatchObject({
      type: 'object',
      properties: {
        params: { type: 'object', properties: { bookId: { type: 'string', format: 'uuid' } } },
        body: { type: 'object', properties: { to: { type: 'string', minLength: 2 } } },
      },
      required: ['params', 'body'],
    });
    const books = tools.find((tool) => tool.name === 'library_list_books');
    expect(books?.description).toBe('The books on the shelves, with who is asking.');
    expect(books?.annotations).toEqual({ readOnlyHint: true });
    expect(books?.inputSchema.required ?? []).toEqual([]);
  });

  it('lists a role’s tools only for that role', async () => {
    const { tools } = await support.listTools();
    expect(tools.map((tool) => tool.name)).toEqual([
      // Who can do what in an account (W9): listed to anyone signed in; a call needs the right.
      'identity_list_rights',
      'identity_list_part_offers',
      'connect_describe_product',
      'library_list_books',
      'library_read_note',
      'library_lend_book',
      'library_fine_reader',
    ]);
    // A content tool is no tool of support's, nor is an Owner's.
    for (const name of [
      'library_list_shelves',
      'automation_list_dials',
      'connect_list_reachable',
    ]) {
      await expect(support.callTool({ name, arguments: {} })).rejects.toThrow(
        `Unknown tool: ${name}`,
      );
    }
  });

  it('discovers installed capabilities through the same read as HTTP and agents', async () => {
    const result = await support.callTool({ name: 'connect_describe_product', arguments: {} });
    expect(result.isError).not.toBe(true);
    const description = json(result);
    expect(description.packages.map((p: { key: string }) => p.key)).toContain('library');
    expect(description.channels).toEqual([]);
    const read = await owner.callTool({
      name: 'connect_list_reachable',
      arguments: { params: { accountId: MINIMAL.account.id, userId: MINIMAL.member.id } },
    });
    expect(read.isError).not.toBe(true);
    expect(json(read)).toEqual({ channels: [] });
  });

  it('answers a read with the route’s answer, acting for the operator through the door mcp', async () => {
    const result = await support.callTool({
      name: 'library_list_books',
      arguments: { query: { title: 'Moby' } },
    });
    expect(result.isError).toBeFalsy();
    expect(json(result)).toEqual({
      kind: 'operator',
      id: MINIMAL.member.id,
      roles: ['support'],
      via: 'mcp',
      credentialId: registered.id,
      title: 'Moby',
    });
  });

  it('makes an action wait with its item in the inbox, never running it', async () => {
    const result = await support.callTool({
      name: 'library_lend_book',
      arguments: { params: { bookId: BOOK }, body: { to: 'Ada' } },
    });
    expect(result.isError).toBeFalsy();
    const { waiting } = json(result);
    expect(waiting).toEqual({
      itemId: expect.any(String),
      displayId: expect.stringMatching(/^IN-/),
    });
    expect(ran).toEqual([]);
    const item = await t.app.orm.em.fork().findOneOrFail(InboxItem, { id: waiting.itemId });
    expect(item).toMatchObject({ kind: 'ai_draft', displayId: waiting.displayId });
    const [row] = await t.app.orm.em
      .fork()
      .execute("select actor_id, via, result from audit_log where action = 'library.lend_book'");
    expect(row).toEqual({ actor_id: MINIMAL.member.id, via: `mcp:${registered.id}`, result: 'ok' });
  });

  it('runs a fine up to 100 at once and holds a larger one for the Owner, through the console, an API key and MCP', async () => {
    const READER = '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c99';
    const OWNER = MINIMAL.owner.id;
    const SUPPORT = MINIMAL.member.id;
    const ownerActor = { kind: 'operator' as const, id: OWNER, roles: ['owner'] };
    const made = await createKey(t.app.ctx({ actor: ownerActor }), {
      kind: 'api',
      name: 'Fines',
      roles: ['support'],
      expiresInDays: 30,
    });
    const keyId = made.key.id;
    const post = (url: string, headers: Record<string, string>, payload: object) =>
      t.server.inject({ method: 'POST', url, headers, payload });
    const inConsole = (cookies: Jar) => ({ cookie: cookies.header(), origin: ADMIN });
    const withKey = { 'x-api-key': made.secret };
    const fine = (headers: Record<string, string>, amount: number) =>
      post(`/v1/admin/readers/${READER}/fine`, headers, { amount });
    const viaMcp = async (amount: number) =>
      json(
        await support.callTool({
          name: 'library_fine_reader',
          arguments: { params: { readerId: READER }, body: { amount } },
        }),
      );

    // Up to 100: it runs at once, as whoever called, at every door.
    expect((await fine(inConsole(supportCookies), 50)).json()).toEqual({ ok: true });
    expect((await fine(withKey, 60)).json()).toEqual({ ok: true });
    expect(await viaMcp(100)).toEqual({ ok: true });
    expect(ran).toEqual([`fine 50 as ${SUPPORT}`, `fine 60 as ${keyId}`, `fine 100 as ${SUPPORT}`]);

    // Above 100: it waits for the Owner, at every door, the console's person too.
    const asked = [await fine(inConsole(supportCookies), 150), await fine(withKey, 160)];
    expect(asked.map((res) => res.statusCode)).toEqual([202, 202]);
    const waiting = [...asked.map((res) => res.json().waiting), (await viaMcp(170)).waiting];
    const items = waiting.map((w: { itemId: string }) => w.itemId);
    expect(ran).toHaveLength(3);

    // Only an approver decides, and only in the console: not support, a key or an MCP client.
    const approve = (itemId: string, headers: Record<string, string>) =>
      post(`/v1/admin/approvals/${itemId}/approve`, headers, {});
    const first = items[0] as string;
    expect((await approve(first, inConsole(supportCookies))).statusCode).toBe(403);
    expect((await approve(first, withKey)).statusCode).toBe(403);
    await expect(
      support.callTool({ name: 'rules_approve_call', arguments: { params: { itemId: first } } }),
    ).rejects.toThrow('Unknown tool');

    // The Owner approves each: it runs once, as who asked, through the door they came through.
    for (const itemId of items) {
      expect((await approve(itemId, inConsole(ownerCookies))).json()).toEqual({
        resolution: 'approved',
      });
    }
    expect((await approve(first, inConsole(ownerCookies))).json().code).toBe('approval_closed');
    expect(ran.slice(3)).toEqual([
      `fine 150 as ${SUPPORT}`,
      `fine 160 as ${keyId}`,
      `fine 170 as ${SUPPORT}`,
    ]);

    // Audited with both names: who asked, through which door, and the Owner who approved it.
    const rows = await t.app.orm.em
      .fork()
      .execute(
        "select actor_kind, actor_id, via, detail from audit_log where action = 'library.fine_reader' and detail->>'approval' is not null order by at",
      );
    const approved = (approval: string | undefined) => ({ approval, approvedBy: OWNER });
    expect(rows).toEqual([
      { actor_kind: 'operator', actor_id: SUPPORT, via: null, detail: approved(items[0]) },
      {
        actor_kind: 'client',
        actor_id: keyId,
        via: `api-key:${keyId}`,
        detail: approved(items[1]),
      },
      {
        actor_kind: 'operator',
        actor_id: SUPPORT,
        via: `mcp:${registered.id}`,
        detail: approved(items[2]),
      },
    ]);
  });

  it('can’t call a route no module offers', async () => {
    for (const name of ['library_burn_book', 'connect_create_client', 'library_nothing']) {
      await expect(
        owner.callTool({ name, arguments: { params: { bookId: BOOK } } }),
      ).rejects.toThrow(`Unknown tool: ${name}`);
    }
    expect(ran).toEqual([]);
  });

  it('answers the route’s refusals as errors, and keeps a call on its own route', async () => {
    const bad = await support.callTool({
      name: 'library_lend_book',
      arguments: { params: { bookId: 'not-an-id' }, body: { to: 'Ada' } },
    });
    expect(bad.isError).toBe(true);
    expect(json(bad)).toMatchObject({
      code: 'validation_failed',
      details: { issues: [{ path: 'params/bookId' }] },
    });
    const short = await support.callTool({
      name: 'library_lend_book',
      arguments: { params: { bookId: BOOK }, body: { to: 'A' } },
    });
    expect(json(short)).toMatchObject({ code: 'validation_failed' });
    expect(short.isError).toBe(true);

    // A parameter that a URL would read as a path is refused, never sent elsewhere.
    for (const name of ['..', '.']) {
      const moved = await support.callTool({
        name: 'library_read_note',
        arguments: { params: { name } },
      });
      expect(moved.isError).toBe(true);
      expect(json(moved).code).toBe('bad_request');
    }
    const odd = await support.callTool({
      name: 'library_read_note',
      arguments: { params: { name: '../shelves?x=1' } },
    });
    expect(json(odd)).toEqual({ name: '../shelves?x=1' });
    expect(ran).toEqual([]);
  });

  it('offers the playbooks as prompts, to those who may read them', async () => {
    const { prompts } = await owner.listPrompts();
    expect(prompts).toEqual([{ name: 'support', title: 'Support' }]);
    const prompt = await owner.getPrompt({ name: 'support' });
    expect(prompt).toMatchObject({
      description: 'Support',
      messages: [{ role: 'user', content: { type: 'text', text: PLAYBOOK } }],
    });
    for (const name of ['billing', '../secrets']) {
      await expect(owner.getPrompt({ name })).rejects.toThrow();
    }
    // The playbooks' routes are an Owner's.
    expect((await support.listPrompts()).prompts).toEqual([]);
    await expect(support.getPrompt({ name: 'support' })).rejects.toThrow('Unknown prompt');
  });
});
