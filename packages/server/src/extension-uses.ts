import { isWaiting, type Waiting } from './actions.ts';
import type { App } from './app.ts';
import { type ActionInput, findRoute, offersRoute, runAction } from './doors.ts';
import { forbidden } from './errors.ts';
import { flowScope } from './flow-context.ts';
import type { Ctx } from './module.ts';

export type Used<T = unknown> =
  | { done: T }
  | Waiting
  | { missing: 'not_installed' | 'not_offered' };

/** Whether a package that's on offers `key` (for a screen or a plan to ask first). */
export function offered(app: App, key: string): boolean {
  const found = findRoute(app, key);
  return found !== undefined && offersRoute(app, found);
}

/** Call another package's offered action as `ctx.actor`, from the extension whose handler runs (`ctx.extension`). */
export async function useAction(ctx: Ctx, key: string, input?: ActionInput): Promise<Used> {
  // The flow dispatch also checks uses and reads, and stops the step on a missing target.
  if (flowScope(ctx)) return { done: await runAction(ctx, key, input) };
  const caller = ctx.extension
    ? ctx.app.composition.byKey.get(ctx.extension)?.extension
    : undefined;
  if (!caller?.uses?.includes(key)) {
    throw new Error(`useAction requires the calling extension to declare "${key}" in uses`);
  }
  const target = key.split('.')[0] ?? '';
  if (!ctx.app.composition.byKey.has(target)) return { missing: 'not_installed' };
  if (!offered(ctx.app, key)) return { missing: 'not_offered' };

  const reads = ctx.app.composition.extensions.get(ctx.extension ?? '')?.reads ?? [];
  const carries = (findRoute(ctx.app, key)?.route.carries ?? []).filter(
    (kind) => !reads.includes(kind),
  );
  if (carries.length) throw forbidden({ carries });
  const answer = await runAction(ctx, key, input);
  return isWaiting(answer) ? answer : { done: answer };
}
