// Rights in identity (W9) through every door: an account's owner gives one person the go-live
// right on one project, and the console, an API key and an MCP client refuse it to everyone else
// in the account, and allow it to that person on that project only. A person alone in an account
// holds every right. Made-up people, accounts and projects only.
import { uuidv7 } from '@buffcore/db';
import { type Actor, runAction } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import audit from './audit/manifest.ts';
import { hashKey } from './connect/api-keys.ts';
import { ApiKey } from './connect/entities.ts';
import { connectModule } from './connect/manifest.ts';
import { closeAuth } from './identity/auth.ts';
import { Account, AccountMember, Operator } from './identity/entities.ts';
import { identityModule } from './identity/manifest.ts';
import { accountRoles, launched, PROJECTS, projects } from './identity/test/projects.ts';
import { inboxModule } from './inbox/manifest.ts';
import rules from './rules/manifest.ts';

const TEAM = uuidv7();
const SOLO = uuidv7();
const ELSEWHERE = uuidv7();
const [P1, P2, PS, PX] = [uuidv7(), uuidv7(), uuidv7(), uuidv7()];
PROJECTS.set(P1, TEAM).set(P2, TEAM).set(PS, SOLO).set(PX, ELSEWHERE);

/** The team: its owner, two builders, a viewer; and someone alone in their own account. */
const OLIVIA = uuidv7();
const DEE = uuidv7();
const BEN = uuidv7();
const SAM = uuidv7();
const SOLA = uuidv7();
const PEOPLE = { OLIVIA, DEE, BEN, SAM, SOLA };
const keys = new Map<string, string>();

type Door = 'console' | 'api key' | 'mcp';
const DOORS: Door[] = ['console', 'api key', 'mcp'];
/** The headers a person's call carries through a door: each is an operator (product role support). */
function through(door: Door, person: string): Record<string, string> {
  const operator: Actor = { kind: 'operator', id: person, roles: ['support'] };
  if (door === 'console') return actAs(operator);
  if (door === 'mcp') return actAs({ ...operator, via: 'mcp', credentialId: uuidv7() });
  return { 'x-api-key': keys.get(person) ?? '' };
}

async function seed(t: TestApp): Promise<void> {
  const em = t.app.orm.em.fork();
  em.create(Account, { id: TEAM, displayId: 'A-TEAM01', kind: 'default' });
  em.create(Account, { id: SOLO, displayId: 'A-SOLO01', kind: 'default' });
  em.create(Account, { id: ELSEWHERE, displayId: 'A-ELSE01', kind: 'default' });
  const roles = { [OLIVIA]: 'owner', [DEE]: 'builder', [BEN]: 'builder', [SAM]: 'viewer' };
  for (const [userId, role] of Object.entries(roles)) {
    em.create(AccountMember, { accountId: TEAM, userId, role });
  }
  em.create(AccountMember, { accountId: SOLO, userId: SOLA, role: 'viewer' });
  em.create(AccountMember, { accountId: ELSEWHERE, userId: uuidv7(), role: 'owner' });
  em.create(AccountMember, { accountId: ELSEWHERE, userId: DEE, role: 'owner' });
  for (const person of Object.values(PEOPLE)) {
    em.create(Operator, { userId: person, roles: ['support'] });
    const secret = `sk_api_${person.replaceAll('-', '')}`;
    keys.set(person, secret);
    em.create(ApiKey, {
      kind: 'api',
      name: 'script',
      prefix: secret.slice(0, 13),
      keyHash: hashKey(secret),
      operatorId: person,
      roles: ['support'],
      expiresAt: new Date(Date.now() + 86_400_000),
    });
  }
  await em.flush();
}

describe('rights in an account, through every door', () => {
  let t: TestApp;
  const post = (url: string, headers: Record<string, string>) =>
    t.server.inject({ method: 'POST', url, headers });
  const put = (url: string, headers: Record<string, string>, payload: object) =>
    t.server.inject({ method: 'PUT', url, headers, payload });
  const goLiveOn = (project: string, headers: Record<string, string>) =>
    post(`/v1/projects/${project}/go-live`, headers);
  const giveDee = (rights: object[]) =>
    put(`/v1/accounts/${TEAM}/members/${DEE}/rights`, through('console', OLIVIA), {
      role: 'builder',
      rights,
    });

  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identityModule({ accountRoles }),
        audit,
        inboxModule(),
        rules,
        connectModule(),
        projects,
      ],
      product: { features: ['api-keys', 'mcp-server'] },
    });
    await seed(t);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });
  beforeEach(() => {
    launched.length = 0;
  });

  it('lets the owner give one person the go-live right on one project', async () => {
    const given = await giveDee([{ gives: 'projects.go_live', part: { type: 'project', id: P1 } }]);
    expect(given.json()).toEqual({ ok: true });
    const list = (door: Door) =>
      t.server.inject({
        method: 'GET',
        url: `/v1/accounts/${TEAM}/rights`,
        headers: through(door, OLIVIA),
      });
    // In the console, each member and project by name (no member's is on file here); a machine
    // door gets IDs only.
    const seen = (await list('console')).json();
    expect(seen.people).toContainEqual({
      userId: DEE,
      name: '',
      role: 'builder',
      rights: [{ gives: 'projects.go_live', part: { type: 'project', id: P1 } }],
    });
    expect(seen.parts.map((p: { id: string }) => p.id)).toEqual([P1, P2]);
    for (const door of ['mcp', 'api key'] as const) {
      const { people, parts } = (await list(door)).json();
      expect(
        people.filter((p: object) => 'name' in p),
        door,
      ).toEqual([]);
      expect(parts, door).toEqual([]);
    }
  });

  it('allows it to that person on that project only, at every door', async () => {
    for (const door of DOORS) {
      const on = (project: string) => goLiveOn(project, through(door, DEE));
      expect((await on(P1)).statusCode, door).toBe(200);
      const refused = await on(P2);
      expect(refused.statusCode, door).toBe(403);
      expect(refused.json(), door).toMatchObject({
        code: 'forbidden',
        details: { right: 'projects.go_live' },
      });
    }
    expect(launched).toEqual([P1, P1, P1]);
  });

  it('refuses it to everyone else in the account but its owner, at every door', async () => {
    for (const door of DOORS) {
      for (const person of [BEN, SAM]) {
        for (const project of [P1, P2]) {
          const refused = await goLiveOn(project, through(door, person));
          expect(refused.statusCode, `${door} ${project}`).toBe(403);
        }
      }
      // The account's owner holds every right in it.
      expect((await goLiveOn(P2, through(door, OLIVIA))).statusCode, door).toBe(200);
    }
    expect(launched).toEqual([P2, P2, P2]);
  });

  it('gives a role what its preset holds, and nothing in an account one isn’t in', async () => {
    const change = (person: string) => post(`/v1/projects/${P2}/changes`, through('mcp', person));
    expect((await change(BEN)).statusCode).toBe(200);
    expect((await change(SAM)).statusCode).toBe(403);
    // Dee owns another account; it gives nothing in this one beyond what she holds here.
    expect((await goLiveOn(PX, through('console', DEE))).statusCode).toBe(200);
    expect((await goLiveOn(PX, through('console', BEN))).statusCode).toBe(403);
    // An operator's product roles give no right in an account.
    const owner = actAs({ kind: 'operator', id: uuidv7(), roles: ['owner'] });
    expect((await goLiveOn(P1, owner)).statusCode).toBe(403);
  });

  it('holds no right for an agent, nor for a caller nobody signed in', async () => {
    const agent = t.app.ctx({ actor: { kind: 'agent', id: 'support.draft_reply' } });
    await expect(
      runAction(agent, 'projects.go_live', { params: { projectId: P1 } }),
    ).rejects.toMatchObject({ code: 'forbidden', details: { right: 'projects.go_live' } });
    expect((await goLiveOn(P1, {})).statusCode).toBe(401);
  });

  it('lets a person alone in an account pass every check, at every door', async () => {
    for (const door of DOORS) {
      const headers = through(door, SOLA);
      expect((await goLiveOn(PS, headers)).statusCode, door).toBe(200);
      expect((await post(`/v1/projects/${PS}/changes`, headers)).statusCode, door).toBe(200);
      const listed = await t.server.inject({
        method: 'GET',
        url: `/v1/accounts/${SOLO}/rights`,
        headers,
      });
      expect(listed.statusCode, door).toBe(200);
    }
    const saved = await put(`/v1/accounts/${SOLO}/roles/viewer`, through('console', SOLA), {
      actions: ['identity.list_rights', 'projects.start_change'],
    });
    expect(saved.json()).toEqual({ ok: true });
    // Alone in their account, they hold nothing in another.
    expect((await goLiveOn(P1, through('console', SOLA))).statusCode).toBe(403);
  });

  it('changes rights only through a person: no machine may', async () => {
    const asked = await put(`/v1/accounts/${TEAM}/members/${SAM}/rights`, through('mcp', OLIVIA), {
      role: 'builder',
      rights: [],
    });
    expect(asked.json()).toMatchObject({ code: 'forbidden', details: { offered: false } });
    // And only for whoever holds the right to change them.
    const refused = await put(
      `/v1/accounts/${TEAM}/members/${SAM}/rights`,
      through('console', BEN),
      {
        role: 'owner',
        rights: [],
      },
    );
    expect(refused.json()).toMatchObject({ details: { right: 'identity.set_rights' } });
  });

  it('takes the right back at once', async () => {
    expect((await giveDee([])).json()).toEqual({ ok: true });
    for (const door of DOORS) {
      expect((await goLiveOn(P1, through(door, DEE))).statusCode, door).toBe(403);
    }
    expect(launched).toEqual([]);
  });
});
