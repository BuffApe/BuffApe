// A note's machine: a machine key the account holds for one note reads that note's title, and
// nothing else; nobody else reads it there.
import { createMachineKey, MACHINE_KEY_HEADER } from '@buffcore/modules/connect';
import {
  actAs,
  createProductTestApp,
  MINIMAL,
  member,
  type TestApp,
} from '@buffcore/modules/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import composition from '../../app.ts';

describe("a note's machine", () => {
  let t: TestApp;
  const write = async (body: string) =>
    (
      await t.server.inject({
        method: 'POST',
        url: '/v1/notes',
        payload: { body },
        headers: actAs(member),
      })
    ).json() as { id: string; title: string; createdAt: string };
  beforeAll(async () => {
    t = await createProductTestApp(composition);
  });
  afterAll(async () => t?.close());

  it('reads the note its key is for, title only, and no other', async () => {
    const [note, other] = [await write('Water the basil.'), await write('Feed the cat.')];
    const { key, secret } = await createMachineKey(t.app.ctx({ actor: member }), {
      part: { type: 'note', id: note.id },
      name: 'Kitchen screen',
      expiresInDays: 30,
    });
    expect(key.accountId).toBe(MINIMAL.account.id);
    const headers = { [MACHINE_KEY_HEADER]: secret };
    const read = await t.server.inject({ url: `/v1/notes/${note.id}/machine`, headers });
    expect(read.statusCode, read.body).toBe(200);
    expect(read.json()).toEqual({ id: note.id, title: note.title, createdAt: note.createdAt });

    const theirs = await t.server.inject({ url: `/v1/notes/${other.id}/machine`, headers });
    expect(theirs.statusCode).toBe(403);
    // The account's other routes don't name the kind; the member doesn't pass as the machine.
    expect((await t.server.inject({ url: '/v1/notes', headers })).statusCode).toBe(403);
    const asMember = await t.server.inject({
      url: `/v1/notes/${note.id}/machine`,
      headers: actAs(member),
    });
    expect(asMember.statusCode).toBe(403);
  });
});
