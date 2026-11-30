import { listAudit } from '@buffcore/contracts/audit';
import { handle, pageOf } from '@buffcore/server';
import { AuditLog } from './entities.ts';

export const routes = [
  handle(listAudit, async ({ query }, ctx) => {
    const { cursor, limit, ...filters } = query;
    const where = Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== undefined));
    const rows = await ctx.em.find(
      AuditLog,
      { ...where, ...(cursor ? { id: { $lt: cursor } } : {}) },
      { orderBy: { id: 'desc' }, limit: limit + 1 },
    );
    const items = rows.map((r) => ({
      id: r.id,
      at: r.at.toISOString(),
      actorKind: r.actorKind,
      actorId: r.actorId,
      via: r.via ?? null,
      action: r.action,
      objectType: r.objectType ?? null,
      objectId: r.objectId ?? null,
      screen: r.screen ?? null,
      result: r.result,
      approvedBy: typeof r.detail?.approvedBy === 'string' ? r.detail.approvedBy : null,
    }));
    return pageOf(items, limit);
  }),
];
