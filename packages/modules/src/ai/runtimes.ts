import type { PurposeDef } from '@buffcore/server';

/**
 * What runs a purpose: `direct` is the AI SDK (calls, streaming, the tool loop, any provider);
 * `claude-agent` is Anthropic's Claude Agent SDK, for agents only.
 */
export type Runtime = 'direct' | 'claude-agent';

/** The runtimes BuffCore has built. A profile on any other is refused. */
export const BUILT_RUNTIMES: readonly Runtime[] = ['direct', 'claude-agent'];

/** The runtimes each kind of purpose may run on. */
export const RUNTIMES_FOR: Readonly<Record<PurposeDef['kind'], readonly Runtime[]>> = {
  call: ['direct'],
  agent: ['direct', 'claude-agent'],
};

/** An agent runtime runs only its own company's models. */
const ONLY_PROVIDER: Partial<Record<Runtime, string>> = { 'claude-agent': 'anthropic' };

/** The runtimes that offer the `research` tool (the provider's own web search). */
const SEARCHES: readonly Runtime[] = ['direct'];

/** Why this purpose can't run on this runtime with these providers, or nothing when it can. */
export function runtimeProblem(
  purpose: Pick<PurposeDef, 'kind' | 'research'>,
  runtime: Runtime,
  providers: readonly string[],
): string | undefined {
  const { kind } = purpose;
  if (!RUNTIMES_FOR[kind].includes(runtime)) return `a ${kind} can't run on the ${runtime} runtime`;
  if (!BUILT_RUNTIMES.includes(runtime)) return `the ${runtime} runtime is not built yet`;
  const only = ONLY_PROVIDER[runtime];
  if (only && providers.some((p) => p !== only))
    return `the ${runtime} runtime runs only ${only} models`;
  if (purpose.research && !SEARCHES.includes(runtime))
    return `research runs on the direct runtime, not ${runtime}`;
  return undefined;
}
