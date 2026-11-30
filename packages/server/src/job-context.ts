import { actsAsMachine } from './actor-kinds.ts';
import { AppError } from './errors.ts';
import type { Ctx } from './module.ts';

// A job payload cannot set this, and an extension handler called by a job does not inherit it.
// Symbol.for lets an installed extension use its own copy of the server package.
const OWNER = Symbol.for('buffcore.jobOwner');
type OwningJob = { owner: string; em: Ctx['em']; runsFlow: boolean };
const owningJob = (ctx: Ctx) => (ctx as Ctx & { [OWNER]?: OwningJob })[OWNER];

export async function withJobOwner(ctx: Ctx, owner: string, run: () => Promise<void>) {
  if (
    !ctx.app.composition.extensions.has(owner) ||
    actsAsMachine(ctx.app, ctx.actor) ||
    ctx.actor?.preview ||
    ctx.actor?.intakeOf
  )
    return run();
  const job: OwningJob = { owner, em: ctx.em, runsFlow: false };
  Object.defineProperty(ctx, OWNER, { configurable: true, value: job });
  try {
    await run();
  } catch (error) {
    // The delegate sees the exception. The worker records a code, with no handler input or actor.
    if (job.runsFlow) throw new AppError('internal');
    throw error;
  } finally {
    Reflect.deleteProperty(ctx, OWNER);
  }
}

export function beginFlowJob(ctx: Ctx): boolean {
  const job = owningJob(ctx);
  if (
    !job ||
    !ctx.job ||
    ctx.extension !== job.owner ||
    ctx.app.composition.jobOwners.get(ctx.job.name) !== job.owner ||
    ctx.em !== job.em ||
    !ctx.em.isInTransaction()
  )
    return false;
  job.runsFlow = true;
  return true;
}
