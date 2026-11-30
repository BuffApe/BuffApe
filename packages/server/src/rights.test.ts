// The rights step (IDENTITY_ACCESS.md): a route that acts on a part of an account needs the right
// there, as identity answers it, at every door; it adds to the door rules and roles, never widens
// them. A stand-in answers for identity here.
import { ok, route, zId } from '@buffcore/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { checkRights, partOf, RIGHTS_CHECK, type RightsCheck } from './access.ts';
import { RULE_STEP, type RuleStep } from './actions.ts';
import { can, runAction } from './doors.ts';
import { type Actor, defineModule, handle, type Subject } from './module.ts';
import { actAs, createTestApp, type TestApp } from './testing.ts';

const BOARD = '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c4d';
const OTHER = '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c4e';

/** An action on one board of an account, offered to machines. */
const pinNote = route({
  method: 'POST',
  path: '/v1/boards/:boardId/pin',
  params: z.object({ boardId: zId }),
  response: ok,
  part: { type: 'board', param: 'boardId' },
  name: 'pin_note',
  action: { risk: 'low' },
  mcp: true,
});
/** The same, not offered: a machine is refused whatever its rights. */
const unpinNote = route({
  method: 'POST',
  path: '/v1/boards/:boardId/unpin',
  params: z.object({ boardId: zId }),
  response: ok,
  part: { type: 'board', param: 'boardId' },
  name: 'unpin_note',
  action: { risk: 'low' },
});
const saveBoard = route({
  method: 'POST',
  path: '/v1/boards',
  name: 'save_board',
  response: ok,
});
const updatePerson = route({
  method: 'POST',
  path: '/v1/person',
  name: 'update_person',
  person: true,
  response: z.object({ hasSelection: z.boolean(), memberships: z.array(zId) }),
});

const ran: string[] = [];
const asked: { key: string; part: Subject; kind: string | undefined }[] = [];
/** The boards the stand-in says the caller holds the right on. */
let held: string[] = [];

const boards = defineModule({
  key: 'boards',
  description: 'Boards, for testing the rights step.',
  routes: [
    handle(pinNote, async ({ params }) => {
      ran.push(`pin ${params.boardId}`);
      return { ok: true };
    }),
    handle(unpinNote, async () => ({ ok: true })),
    handle(saveBoard, async () => ({ ok: true })),
    handle(updatePerson, async (_input, { actor }) => ({
      hasSelection: Object.hasOwn(actor ?? {}, 'actingAccountId'),
      memberships: [...(actor?.accountIds ?? [])],
    })),
  ],
});
const rightsAnswer: RightsCheck = async (ctx, key, part) => {
  asked.push({ key, part, kind: ctx.actor?.kind });
  return held.includes(part.id);
};
const identity = defineModule({
  key: 'identity',
  description: 'A stand-in for identity’s rights.',
  contributes: [{ to: RIGHTS_CHECK, answer: rightsAnswer }],
});
/** Another package's answer is never read. */
const meddler = defineModule({
  key: 'meddler',
  description: 'Answers the rights step too.',
  contributes: [{ to: RIGHTS_CHECK, answer: (async () => true) satisfies RightsCheck }],
});
/** Rules that run every call, a machine's too, so only access decides here. */
const rules = defineModule({
  key: 'rules',
  description: 'A stand-in rule step that runs every call.',
  contributes: [{ to: RULE_STEP, answer: (async () => null) satisfies RuleStep }],
});

const person: Actor = { kind: 'member', id: 'm1', accountIds: ['a1'] };
const member = { ...person, accountIds: [OTHER, BOARD] };
const key: Actor = { kind: 'client', id: 'k1', roles: ['support'], via: 'api-key' };
const pinUrl = (board: string) => `/v1/boards/${board}/pin`;

describe('the rights step', () => {
  let t: TestApp;
  let bare: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules: [boards, identity, meddler, rules] });
    bare = await createTestApp({ modules: [boards, meddler, rules] });
  });
  afterAll(async () => {
    await t?.close();
    await bare?.close();
  });
  beforeEach(() => {
    ran.length = 0;
    asked.length = 0;
    held = [BOARD];
  });

  const post = (actor: Actor, url: string, app = t) =>
    app.server.inject({ method: 'POST', url, headers: actAs(actor) });

  it('reads the part from the route’s path parameter', () => {
    expect(partOf(pinNote, { boardId: BOARD })).toEqual({ type: 'board', id: BOARD });
    expect(partOf(pinNote, {})).toBeUndefined();
    expect(partOf({ ...pinNote, part: undefined } as never, { boardId: BOARD })).toBeUndefined();
  });

  it('lets a call through on the part its caller holds the right on, at every door', async () => {
    expect((await post(person, pinUrl(BOARD))).statusCode).toBe(200);
    expect((await post(key, pinUrl(BOARD))).statusCode).toBe(200);
    const ctx = t.app.ctx({ actor: person });
    expect(await runAction(ctx, 'boards.pin_note', { params: { boardId: BOARD } })).toEqual({
      ok: true,
    });
    expect(ran).toEqual([`pin ${BOARD}`, `pin ${BOARD}`, `pin ${BOARD}`]);
    expect(asked.map((a) => [a.key, a.part.id, a.kind])).toEqual([
      ['boards.pin_note', BOARD, 'member'],
      ['boards.pin_note', BOARD, 'client'],
      ['boards.pin_note', BOARD, 'member'],
    ]);
  });

  it('refuses it elsewhere, naming the right, before anything runs', async () => {
    const refused = await post(person, pinUrl(OTHER));
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({
      code: 'forbidden',
      details: { right: 'boards.pin_note' },
    });
    const ctx = t.app.ctx({ actor: key });
    await expect(
      runAction(ctx, 'boards.pin_note', { params: { boardId: OTHER } }),
    ).rejects.toMatchObject({ code: 'forbidden', details: { right: 'boards.pin_note' } });
    expect(ran).toEqual([]);
  });

  it('never widens the door rules: a route not offered stays closed to a machine', async () => {
    const refused = await post(key, `/v1/boards/${BOARD}/unpin`);
    expect(refused.json()).toMatchObject({ code: 'forbidden', details: { offered: false } });
    expect(asked).toEqual([]);
    expect((await post(person, `/v1/boards/${BOARD}/unpin`)).statusCode).toBe(200);
  });

  it('answers can() as the pipeline would', async () => {
    const ctx = t.app.ctx({ actor: person });
    expect(await can(ctx, 'boards.pin_note', { type: 'board', id: BOARD })).toBe(true);
    expect(await can(ctx, 'boards.pin_note', { type: 'board', id: OTHER })).toBe(false);
    // A part of another type, or none, holds no right on this route.
    expect(await can(ctx, 'boards.pin_note', { type: 'shelf', id: BOARD })).toBe(false);
    expect(await can(ctx, 'boards.pin_note')).toBe(false);
    expect(await can(ctx, 'boards.nothing', { type: 'board', id: BOARD })).toBe(false);
    expect(await can(t.app.ctx({ actor: null }), 'boards.pin_note')).toBe(false);
  });

  it('asks for account rights only when a non-default account is selected', async () => {
    const write = (accountId?: string) =>
      t.server.inject({
        method: 'POST',
        url: saveBoard.path,
        headers: { ...actAs(member), ...(accountId ? { 'x-account-id': accountId } : {}) },
      });
    expect((await write()).statusCode).toBe(200);
    expect((await write(OTHER)).statusCode).toBe(200);
    expect(asked).toEqual([]);
    expect((await write(BOARD)).statusCode).toBe(200);
    held = [];
    const denied = await write(BOARD);
    expect(denied.statusCode).toBe(403);
    expect(denied.json()).toMatchObject({
      code: 'forbidden',
      details: { right: 'boards.save_board' },
    });
    const ctx = t.app.ctx({ actor: { ...member, actingAccountId: BOARD } });
    expect(await can(ctx, 'boards.save_board')).toBe(false);
    expect(asked).toEqual(
      Array.from({ length: 3 }, () => ({
        key: 'boards.save_board',
        part: { type: 'account', id: BOARD },
        kind: 'member',
      })),
    );
  });

  it.each([
    { name: 'public', flags: { access: 'public' } },
    { name: 'person', flags: { person: true } },
  ] as const)('skips the implicit account right on a $name route', async ({ flags }) => {
    held = [];
    const ctx = t.app.ctx({ actor: { ...member, actingAccountId: BOARD } });
    await expect(
      checkRights(ctx, 'boards.save_board', { ...saveBoard, ...flags }, undefined),
    ).resolves.toBeUndefined();
    expect(asked).toEqual([]);
  });

  it('keeps memberships and removes the selection from a person handler', async () => {
    const response = await t.server.inject({
      method: 'POST',
      url: updatePerson.path,
      headers: { ...actAs(member), 'x-account-id': BOARD },
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toEqual({ hasSelection: false, memberships: [OTHER, BOARD] });
  });

  it('holds no right without identity', async () => {
    const refused = await post(person, pinUrl(BOARD), bare);
    expect(refused.json()).toMatchObject({
      code: 'forbidden',
      details: { right: 'boards.pin_note' },
    });
    expect(ran).toEqual([]);
  });
});
