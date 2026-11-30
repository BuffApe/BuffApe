import { foundAgentSchema } from '@buffcore/contracts/workbench';
import { z } from 'zod';
import { agentDiscovery } from './agent-discovery.ts';
import type { UiRoute } from './routes.ts';

/** Read availability again without changing assignments, setup or sign-in. */
export function agentCheckRoute(root: string): UiRoute {
  return {
    method: 'POST',
    path: '/api/agents/check',
    right: 'read:agents',
    handle: async ({ body }) => {
      z.object({})
        .strict()
        .parse(await body());
      return {
        status: 200,
        body: { found: foundAgentSchema.array().parse(await agentDiscovery(root, true)) },
      };
    },
  };
}
