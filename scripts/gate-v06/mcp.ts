// The gate's MCP step: the MCP SDK's client signs in with OAuth as the Owner (password and
// authenticator, PKCE, the console's consent page) over the playground's socket, sees only the
// offered tools, reads the inbox, and asks to pause the profile on the paired device and to remove
// a note: each waits in AI drafts until the Owner approves it, after which the device is refused
// and the note is gone.
import { ADMIN, oauthFlow, REDIRECT } from '../../packages/modules/src/connect/test/oauth-flow.ts';
import type { Family } from '../gate-v05/family.ts';
import { check, type Result, result } from '../gate-v05/result.ts';
import { mcpClient } from './clients.ts';
import type { Stack } from './stack.ts';

/** The text of a tool's answer, read as JSON. */
const json = (answer: { content?: { text?: string }[] }) =>
  JSON.parse(answer.content?.[0]?.text ?? 'null');

/** Connect as the Owner: the 401, the authorization endpoint, consent, the token, then the tools. */
async function connect(s: Stack) {
  const sdk = await mcpClient();
  const flow = oauthFlow(s.t);
  const { cookies } = await flow.owner();
  const registered = await flow.register(cookies, [REDIRECT], 'Claude Code');
  let verifier = '';
  // biome-ignore lint/suspicious/noExplicitAny: the SDK's token shape
  let tokens: any;
  let sentTo: URL | undefined;
  const auth = {
    redirectUrl: REDIRECT,
    clientMetadata: { redirect_uris: [REDIRECT], client_name: 'Claude Code' },
    state: () => 'state-gate',
    clientInformation: () => ({ client_id: registered.id, client_secret: registered.secret }),
    tokens: () => tokens,
    saveTokens: (saved: unknown) => {
      tokens = saved;
    },
    redirectToAuthorization: (url: URL) => {
      sentTo = url;
    },
    saveCodeVerifier: (saved: string) => {
      verifier = saved;
    },
    codeVerifier: () => verifier,
  };
  const transport = () =>
    new sdk.StreamableHTTPClientTransport(new URL(`${s.api}/mcp`), { authProvider: auth });
  const first = transport();
  const challenged = await new sdk.Client({ name: 'gate', version: '1.0.0' }).connect(first).then(
    () => false,
    (e: unknown) => e instanceof sdk.UnauthorizedError,
  );
  if (!sentTo) throw new Error('the server asked for no sign-in');
  const start = await flow.authorize(cookies, Object.fromEntries(sentTo.searchParams));
  let back = String(start.headers.location);
  if (back.startsWith(ADMIN)) back = (await flow.consent(cookies, back)).json().url;
  await first.finishAuth(new URL(back).searchParams.get('code') ?? '');
  const client = new sdk.Client({ name: 'gate', version: '1.0.0' });
  await client.connect(transport());
  return { client, challenged, resource: sentTo.searchParams.get('resource') };
}

/** Approve a waiting draft as the Owner in the console. */
const approve = (s: Stack, itemId: string) =>
  s.owner('POST', `/v1/admin/automation/drafts/${itemId}/approve`, {});

/** 3. An MCP client as the Owner: offered tools only, a read, and two actions that wait. */
export async function mcp(s: Stack, family: Family): Promise<Result> {
  const r = result();
  const { client, challenged, resource } = await connect(s);
  try {
    check(r, challenged, 'the first call is challenged to sign in');
    check(r, resource === `${s.api}/mcp`, 'the token is asked for /mcp');
    const { tools } = await client.listTools();
    const names: string[] = tools.map((t: { name: string }) => t.name);
    r.measured.tools = names.length;
    for (const name of ['inbox_list_items', 'profiles_pause_profile', 'notes_remove_note']) {
      check(r, names.includes(name), `${name} is offered`);
    }
    for (const name of ['inbox_get_item', 'automation_approve_draft', 'connect_create_key']) {
      check(r, !names.includes(name), `${name} is not offered`);
    }

    const listed = json(await client.callTool({ name: 'inbox_list_items', arguments: {} }));
    const items = listed?.items ?? [];
    r.measured.inbox = items.map((i: { kind: string }) => i.kind);
    check(r, items.length > 0, 'it reads the inbox');
    check(
      r,
      items.every((i: object) => !('note' in i) && !('detail' in i)),
      'subjects only',
    );

    const asProfile = s.device(family.secret, family.profileId);
    check(r, (await asProfile('GET', '/v1/notes')).status === 200, 'the device works before');
    const pause = json(
      await client.callTool({
        name: 'profiles_pause_profile',
        arguments: { params: { profileId: family.profileId } },
      }),
    );
    r.measured.pauseWaits = pause?.waiting?.displayId;
    check(r, Boolean(pause?.waiting?.itemId), 'pausing waits in AI drafts');
    check(
      r,
      (await asProfile('GET', '/v1/notes')).status === 200,
      'nothing changed while it waits',
    );
    const paused = await approve(s, pause?.waiting?.itemId);
    check(r, paused.json?.resolution === 'approved', 'the Owner approves it');
    const refused = await asProfile('GET', '/v1/notes');
    r.measured.deviceAfter = refused.json?.code;
    check(
      r,
      refused.status === 403 && refused.json?.code === 'profile_paused',
      'the device is refused',
    );

    const note = await s.member('POST', '/v1/notes', { body: 'An old list to tidy away.' });
    const remove = json(
      await client.callTool({
        name: 'notes_remove_note',
        arguments: { params: { noteId: note.json?.id } },
      }),
    );
    check(r, Boolean(remove?.waiting?.itemId), 'removing a note waits in AI drafts');
    const notes = async () =>
      ((await s.member('GET', '/v1/notes')).json?.items ?? []).map((n: { id: string }) => n.id);
    check(r, (await notes()).includes(note.json?.id), 'the note stays while it waits');
    await approve(s, remove?.waiting?.itemId);
    check(r, !(await notes()).includes(note.json?.id), 'approved, the note is gone');
  } finally {
    await client.close();
  }
  return r;
}
