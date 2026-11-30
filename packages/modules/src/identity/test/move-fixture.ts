import { defineEntity, defineMigration, p, primaryId } from '@buffcore/db';
import { defineModule } from '@buffcore/server';
import type { TestApp } from '@buffcore/server/testing';
import { onMovePart, onPartMoved, type PartMove } from '../part-points.ts';
import { parts } from '../rights.ts';
import { memberFixture } from './member-fixture.ts';

export const MovePart = defineEntity({
  name: 'TestMovePart',
  tableName: 'test_move_parts',
  properties: { id: primaryId(), accountId: p.uuid() },
});
export const MoveRow = defineEntity({
  name: 'TestMoveRow',
  tableName: 'test_move_rows',
  properties: { id: primaryId(), partId: p.uuid(), accountId: p.uuid() },
});
export const moving = { fail: false, failAfter: false, changes: [] as PartMove[] };

export const moveModule = defineModule({
  key: 'mover',
  description: 'Synthetic movable parts and dependent rows',
  entities: [MovePart, MoveRow],
  migrations: [
    defineMigration({
      name: '0001-init',
      up: 'create table test_move_parts (id uuid primary key, account_id uuid not null); create table test_move_rows (id uuid primary key, part_id uuid not null, account_id uuid not null);',
      down: 'drop table test_move_rows; drop table test_move_parts;',
    }),
  ],
  contributes: [
    parts.add({
      project: {
        description: 'A movable synthetic part',
        accountOf: async (ctx, id) =>
          (await ctx.em.findOne(MovePart, { id }, { refresh: true }))?.accountId ?? null,
        moveTo: async (ctx, { id, toAccountId }) => {
          const row = await ctx.em.findOneOrFail(MovePart, { id }, { refresh: true });
          row.accountId = toAccountId;
        },
      },
      fixed: {
        description: 'A synthetic part without moveTo',
        accountOf: async (ctx, id) => (await ctx.em.findOne(MovePart, { id }))?.accountId ?? null,
      },
    }),
    onMovePart.add(async (ctx, move) => {
      await ctx.em.nativeUpdate(MoveRow, { partId: move.id }, { accountId: move.toAccountId });
      if (moving.fail) throw new Error('dependent move failed');
    }),
    onPartMoved.add(async (_ctx, move) => {
      if (moving.failAfter) throw new Error('notification failed');
      moving.changes.push(move);
    }),
  ],
});

export async function moveFixture(t: TestApp) {
  const f = await memberFixture(t);
  moving.fail = false;
  moving.failAfter = false;
  moving.changes = [];
  const em = t.app.orm.em.fork();
  for (const part of [f.part, f.otherPart, f.elsewhere]) {
    const accountId = part === f.elsewhere ? f.otherId : f.accountId;
    em.create(MovePart, { id: part.id, accountId });
    em.create(MoveRow, { partId: part.id, accountId });
  }
  await em.flush();
  return {
    ...f,
    offerInput: (more = {}) => ({
      email: f.email(),
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      ...more,
    }),
    offerPath: `/parts/project/${f.part.id}/offers`,
    offerToken: () => {
      const mail = t.app.outbox.findLast(
        (m) => m.to === f.email() && m.template === 'identity.partOffer',
      );
      const token = mail?.text.match(/\b[a-f0-9]{64}\b/)?.[0];
      if (!token) throw new Error('Expected offer token in the fake outbox');
      return token;
    },
  };
}
export type MoveFixture = Awaited<ReturnType<typeof moveFixture>>;
