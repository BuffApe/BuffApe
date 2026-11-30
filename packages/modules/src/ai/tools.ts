import { type ToolSet, tool } from 'ai';
import type { z } from 'zod';
import { checkInput } from './call.ts';

/** A tool the model may call: a plain function of the product's. It runs for real, with fixtures too. */
export interface AiTool<I = unknown> {
  description: string;
  input: z.ZodType<I>;
  run(input: I): unknown;
}

/** Types a tool's `run` from its input schema: `defineTool({ description, input, run })`. */
export const defineTool = <I>(t: AiTool<I>): AiTool<I> => t;

/** The product's tools for the AI SDK. A tool's result goes to the model, so it gets the input check. */
export function toolSet(
  tools: Readonly<Record<string, AiTool>>,
  forbidden: readonly string[],
): ToolSet {
  return Object.fromEntries(
    Object.entries(tools).map(([name, t]) => [
      name,
      tool({
        description: t.description,
        inputSchema: t.input,
        execute: async (input: unknown) => {
          const output = await t.run(input);
          checkInput(output, forbidden);
          return output;
        },
      }),
    ]),
  );
}
