import type { EntityManager } from '@buffcore/db';
import type { App, Ctx } from '@buffcore/server';

/**
 * The ctx a seed entry (`seedPin`, `seedConsent`) acts in: the system, on the seed's own
 * transaction. Seeds write sample data in development, tests and on staging (`ape seed`), never
 * in production, so an entry called there throws before it writes.
 */
export function seedCtx(em: EntityManager, app: App): Ctx {
  if (app.env.APE_ENV === 'production') throw new Error('Seeds never run in production');
  return { ...app.ctx(), em };
}
