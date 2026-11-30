import { AssistantInput, type AssistantRead } from '@buffcore/contracts/automation';
import { type Ctx, isAppError, reachableRoutes, runAction } from '@buffcore/server';
import { type AiTool, defineTool } from '../ai/index.ts';
import { toolDescription, toolInput } from '../automation/index.ts';
import { ASSISTANT, receivesOf } from './purpose.ts';

/** An operator keeps their session roles; the purpose's class adds a stricter data gate. */
export function assistantRoutes(ctx: Ctx) {
  if (!ctx.actor) return [];
  const receives = receivesOf(ctx.app);
  const allowOut = ctx.app.product.connect?.allowOut ?? [];
  return reachableRoutes(ctx.app, ctx.actor).filter(
    ({ route }) =>
      route.mcp &&
      (route.carries ?? []).every((kind) => receives.includes(kind) && allowOut.includes(kind)),
  );
}

export function assistantTools(ctx: Ctx, reads: AssistantRead[]): Record<string, AiTool> {
  return Object.fromEntries(
    assistantRoutes(ctx)
      .filter(({ route }) => route.method === 'GET' && !route.action)
      .map(({ key, module, route }) => [
        `${module}_${route.name}`,
        defineTool({
          description: toolDescription(route),
          input: toolInput(route),
          run: async (input) => {
            const read: AssistantRead = {
              actionKey: key,
              description: toolDescription(route),
              input: AssistantInput.parse(input),
              state: 'done',
              reason: null,
            };
            reads.push(read);
            try {
              const result = await runAction({ ...ctx, screen: ASSISTANT }, key, input);
              if (key === 'connect.describe_product' || key === 'connect.list_reachable') {
                read.discovery = result;
              }
              return result;
            } catch (error) {
              read.state = 'refused';
              read.reason = isAppError(error) ? error.code : 'read_failed';
              return { refused: read.reason };
            }
          },
        }) as AiTool,
      ]),
  );
}
