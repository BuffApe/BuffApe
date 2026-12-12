// Who may write and publish records, and the actions they do it with (contract 4).
import { operatorRoles } from '@buffcore/modules/identity';
import type { Contribution } from '@buffcore/server';
import { requestKind } from './request.ts';

export { pathMismatch } from './actions.ts';
export * as recordRoutes from './contract.ts';
export { PUBLISH_REQUEST, requestRef } from './request-ref.ts';
export { LATER, routes } from './routes.ts';

/**
 * The operator roles publish adds. A writer creates and edits drafts and asks an editor to
 * publish; an editor also publishes, takes down, schedules, rolls back and edits redirects and the
 * default share image and the navigation. The Owner holds both, and alone deletes.
 */
export const accessRoles: Contribution = operatorRoles.add({ publish: ['writer', 'editor'] });

/** What publish's `contributes` takes for its records' access. */
export const access: Contribution[] = [accessRoles, requestKind];
