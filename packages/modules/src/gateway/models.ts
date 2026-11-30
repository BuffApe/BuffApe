import { GATEWAY_PURPOSE, type GatewayModels } from '@buffcore/contracts/gateway';
import type { Ctx } from '@buffcore/server';
import { aiConfig, type Candidate, candidateProblems, findPurpose, MODELS } from '../ai/index.ts';

/**
 * Model names at the gateway: BuffCore's catalog (`ai/models.ts`), each as `<provider>/<model>`
 * (`anthropic/claude-haiku-5-5`). `GET /v1/gateway/models` lists those the gateway's class clears
 * here: its provider cleared for the class (a development provider only outside production and staging) and,
 * for live calls, its credentials set.
 */

export const nameOf = (c: Candidate) => `${c.provider}/${c.model}`;

/** The catalog model a name names, or nothing: names outside the catalog are never called. */
export const catalogModel = (name: string): Candidate | undefined => {
  const found = MODELS.find((m) => nameOf(m) === name);
  return found && { provider: found.provider, model: found.model };
};

/** The models a gateway call may name here, in the catalog's order. */
export function listModels(ctx: Ctx): GatewayModels {
  const purpose = findPurpose(ctx, GATEWAY_PURPOSE);
  const config = aiConfig(ctx.app);
  // A class the product didn't configure clears nothing.
  const cleared = config.classes[purpose.class]
    ? MODELS.filter((m) => candidateProblems(ctx.app, config, purpose, m).length === 0)
    : [];
  return {
    object: 'list',
    data: cleared.map((m) => ({
      id: nameOf(m),
      object: 'model' as const,
      created: 0,
      owned_by: m.provider,
    })),
  };
}
