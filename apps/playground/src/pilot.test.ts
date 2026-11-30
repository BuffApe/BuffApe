// The playground's v0.6 configuration: the test phrase raises a high flag, its note reads for an
// operator (audited), the report categories land where the config says, replies may be drafted,
// and the Notes action offered to machines waits for a person. Made-up people and words only.
import { runSeeds } from '@buffcore/db';
import { draftsReplies } from '@buffcore/modules/automation';
import { closeAuth, MINIMAL } from '@buffcore/modules/identity';
import { type Actor, reachableRoutes } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import composition from './app.ts';
import { SAFETY_TEST_PHRASE } from './modules/notes/contract.ts';

const member = actAs({ kind: 'member', id: MINIMAL.member.id, accountIds: [MINIMAL.account.id] });
const owner = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] });

describe('the playground’s pilot configuration', () => {
  let t: TestApp;
  const inject = (
    method: 'GET' | 'POST' | 'DELETE',
    url: string,
    headers = member,
    payload?: object,
  ) => t.server.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  const flags = () =>
    t.app.orm.em
      .fork()
      .execute<{ id: string; severity: string; subject: string; ref: string; detail: object }[]>(
        "select id, severity, subject, ref, detail from inbox_items where kind = 'flag' order by id",
      );

  beforeAll(async () => {
    t = await createTestApp({
      modules: [...composition.modules],
      product: composition.product,
    });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('raises a high flag for a note with the test phrase, naming no one and quoting nothing', async () => {
    await inject('POST', '/v1/notes', member, { body: 'Buy bread and milk.' });
    expect(await flags()).toEqual([]);
    const body = `Trying the inbox: ${SAFETY_TEST_PHRASE.toUpperCase()}, as a made-up note.`;
    const note = (await inject('POST', '/v1/notes', member, { body })).json();
    const [flag] = await flags();
    expect(flag).toEqual({
      id: expect.any(String),
      severity: 'high',
      subject: 'A note matched the safety test phrase',
      ref: `note:${note.id}`,
      detail: { type: 'test_phrase', noteId: note.id },
    });

    // The flag's panel reads the note: an audited read, for support and the Owner.
    const read = await inject('GET', `/v1/admin/notes/${note.id}`, owner);
    expect(read.json()).toMatchObject({ id: note.id, body, accountId: MINIMAL.account.id });
    const [row] = await t.app.orm.em
      .fork()
      .execute("select result from audit_log where action = 'notes.get_note'");
    expect(row).toEqual({ result: 'ok' });
    expect((await inject('GET', `/v1/admin/notes/${note.id}`, member)).statusCode).toBe(403);
  });

  it('lands reports by category: two in Support, "felt wrong" as a medium flag', async () => {
    const categories = await inject('GET', '/v1/reports/categories');
    expect(categories.json().categories).toEqual(['problem', 'question', 'felt_wrong']);
    const before = (await flags()).length;
    await inject('POST', '/v1/reports', member, { category: 'felt_wrong', text: 'It felt odd.' });
    const after = await flags();
    expect(after).toHaveLength(before + 1);
    expect(after.at(-1)).toMatchObject({ severity: 'medium' });
    const sent = await inject('POST', '/v1/reports', member, {
      category: 'question',
      text: 'How?',
    });
    expect(sent.statusCode).toBe(200);
    // The reply's class receives what reports hold, so replies are drafted.
    expect(draftsReplies(t.app)).toBe(true);
  });

  it('offers Remove a note to machines, as an action that waits for a person', () => {
    const mcp: Actor = { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'], via: 'mcp' };
    const reached = reachableRoutes(t.app, mcp).map((r) => `${r.module}.${r.route.name}`);
    expect(reached).toContain('notes.remove_note');
    // The note's own text never leaves: reading one isn't offered, only how many there are (the
    // user door's, which an operator's client reaches too, and which says nothing of a note).
    expect(reached.filter((key) => key.startsWith('notes.')).sort()).toEqual([
      'notes.count_notes',
      'notes.remove_note',
    ]);
  });

  it("offers a member's own AI client how many notes their account has, and never a note", async () => {
    const door: Actor = {
      kind: 'member',
      id: MINIMAL.member.id,
      accountIds: [MINIMAL.account.id],
      via: 'mcp',
      credentialId: MINIMAL.owner.credentialId,
    };
    const reached = reachableRoutes(t.app, door).map((r) => `${r.module}.${r.route.name}`);
    expect(reached).toContain('notes.count_notes');
    expect(reached).not.toContain('notes.list_notes');
    await inject('POST', '/v1/notes', member, { body: 'Shopping list.' });
    const counted = await inject('GET', '/v1/notes/count', actAs(door));
    expect(counted.json().count).toBeGreaterThan(0);
    expect((await inject('GET', '/v1/notes', actAs(door))).statusCode).toBe(403);
  });

  it('removes a note when a person in the console runs it', async () => {
    const note = (await inject('POST', '/v1/notes', member, { body: 'Old list.' })).json();
    expect((await inject('DELETE', `/v1/admin/notes/${note.id}`, owner)).json()).toEqual({
      ok: true,
    });
    expect((await inject('DELETE', `/v1/admin/notes/${note.id}`, owner)).statusCode).toBe(404);
    expect((await inject('GET', `/v1/admin/notes/${note.id}`, owner)).statusCode).toBe(404);
  });

  it('says what removing a note changes on its AI draft, in the reader’s language, quoting nothing', async () => {
    const bound = t.app.modules
      .find((m) => m.key === 'notes')
      ?.routes?.find((b) => b.route.name === 'remove_note');
    const req = { params: { noteId: MINIMAL.account.id } } as never;
    const described = await bound?.describe?.(req, t.app.ctx({ locale: 'es' }));
    expect(described).toEqual({
      effects: ['Quita una nota de su cuenta. No se puede recuperar.'],
      undo: null,
    });
  });
});
