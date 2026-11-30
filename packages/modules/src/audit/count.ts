import type { EntityManager } from '@buffcore/db';
import { AuditLog } from './entities.ts';

/** How many audit rows say this about one object (e.g. any successful action on an inbox item). */
export const auditCount = (
  em: EntityManager,
  where: { objectType: string; objectId: string; result?: 'ok' | 'denied' | 'error' },
) => em.count(AuditLog, where);
