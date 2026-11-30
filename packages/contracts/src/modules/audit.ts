import { z } from 'zod';
import { cursorQuery, page, zId } from '../common.ts';
import { route } from '../route.ts';

export const AuditRow = z.object({
  id: zId,
  at: z.iso.datetime(),
  /** One of the kernel's `ACTOR_KINDS`, or a kind a package adds (identity's `actorKinds`). */
  actorKind: z.string(),
  actorId: z.string(),
  via: z.string().nullable(),
  action: z.string(),
  objectType: z.string().nullable(),
  objectId: z.string().nullable(),
  screen: z.string().nullable(),
  result: z.enum(['ok', 'denied', 'error']),
  /** A call a person approved: the operator who approved it (the actor is who asked). */
  approvedBy: z.string().nullable(),
});
export type AuditRow = z.infer<typeof AuditRow>;

export const listAudit = route({
  method: 'GET',
  path: '/v1/admin/audit',
  query: cursorQuery.extend({
    actorKind: z.string().optional(),
    actorId: z.string().optional(),
    action: z.string().optional(),
    objectType: z.string().optional(),
    objectId: z.string().optional(),
  }),
  response: page(AuditRow),
  roles: ['owner'],
  name: 'list_entries',
  description:
    'The audit log: operator writes, agent actions and named sensitive reads, newest first.',
  closedBecause: "An operator's console action",
});
