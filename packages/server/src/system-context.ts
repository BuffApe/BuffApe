import { AsyncLocalStorage } from 'node:async_hooks';
import type { Actor, Ctx } from './module.ts';

type Execution =
  | { kind: 'request' }
  | { kind: 'job'; job: NonNullable<Ctx['job']>; flowStart: boolean }
  | { kind: 'flow'; ctx: Ctx };

// Installed extensions may load another copy of the server package in the same process.
const EXECUTION = Symbol.for('buffcore.executionContext');
const processScope = globalThis as typeof globalThis & {
  [EXECUTION]?: AsyncLocalStorage<Execution>;
};
processScope[EXECUTION] ??= new AsyncLocalStorage<Execution>();
const execution = processScope[EXECUTION];

export const inRequest = (run: () => void) => execution.run({ kind: 'request' }, run);

export async function inJob<T>(
  job: NonNullable<Ctx['job']>,
  flowStart: boolean,
  run: () => Promise<T>,
): Promise<T> {
  const scope = { kind: 'job' as const, job, flowStart: flowStart && !execution.getStore() };
  try {
    return await execution.run(scope, run);
  } finally {
    scope.flowStart = false;
  }
}

export const inFlow = <T>(ctx: Ctx, run: () => T): T => execution.run({ kind: 'flow', ctx }, run);

export function currentFlowContext(): Ctx | undefined {
  const current = execution.getStore();
  return current?.kind === 'flow' ? current.ctx : undefined;
}

// This identifies an eligible source for a flow start. The job actor is independent of it.
const SOURCE = Symbol.for('buffcore.systemContext');
type SystemCtx = Ctx & { [SOURCE]?: Actor };

export function markSystemContext(ctx: SystemCtx): Ctx {
  if (!execution.getStore() && ctx.actor?.kind === 'system' && ctx.actor.accountId === undefined) {
    ctx[SOURCE] = ctx.actor;
  }
  return ctx;
}

export function isSystemContext(ctx: SystemCtx): boolean {
  const current = execution.getStore();
  return (
    ctx.actor?.kind === 'system' &&
    ctx.actor.accountId === undefined &&
    (current
      ? current.kind === 'job' && current.flowStart && current.job === ctx.job
      : ctx[SOURCE] === ctx.actor)
  );
}
