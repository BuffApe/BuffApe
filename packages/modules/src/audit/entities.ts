import { defineEntity, p, primaryId } from '@buffcore/db';

/** One table: who did what, when, from which screen, and the result. No reasons, no personal details. */
export const AuditLog = defineEntity({
  name: 'AuditLog',
  tableName: 'audit_log',
  properties: {
    id: primaryId(),
    at: p
      .datetime()
      .onCreate(() => new Date())
      .index(),
    /** One of the kernel's actor kinds, or one a package adds. */
    actorKind: p.text(),
    actorId: p.string().index(),
    via: p.string().nullable(),
    action: p.string(),
    objectType: p.string().nullable(),
    objectId: p.string().nullable().index(),
    screen: p.string().nullable(),
    result: p.enum(['ok', 'denied', 'error'] as const),
    detail: p.json<Record<string, unknown>>().nullable(),
  },
});
