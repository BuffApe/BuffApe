import { APICallError, type LanguageModel } from 'ai';
import type { Fixture } from './config.ts';

type ModelV4 = Extract<LanguageModel, { specificationVersion: 'v4' }>;
type Part =
  Awaited<ReturnType<ModelV4['doStream']>>['stream'] extends ReadableStream<infer P> ? P : never;

const usageOf = (usage: Fixture['usage']) => ({
  inputTokens: {
    total: usage?.inputTokens ?? 0,
    noCache: undefined,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: usage?.outputTokens ?? 0, text: undefined, reasoning: undefined },
});

/** Text in pieces a word long, spaces kept: joined, they give the text back exactly. */
const words = (text: string): string[] => text.split(/(?<=\s)/).filter(Boolean);

/**
 * A provider failing as the fixture says, before any output: an error, a rate limit (HTTP 429, as
 * a provider answers one), or no answer until the call's own time limit stops it.
 */
function failing(fails: NonNullable<Fixture['fails']>, signal: AbortSignal | undefined) {
  if (fails === 'rate_limited') {
    const limited = { url: 'fixture', requestBodyValues: {}, statusCode: 429, isRetryable: true };
    return Promise.reject(new APICallError({ message: 'Rate limited (fixture)', ...limited }));
  }
  if (fails === 'timeout' && signal) {
    return new Promise<never>((_resolve, reject) =>
      signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
    );
  }
  return Promise.reject(new Error(`The model failed (fixture: ${fails})`));
}

/**
 * A model that replays a fixture as a stream (`APE_AI_MODE=fixture`), for every call and agent
 * run. While it has tool steps left (`toolSteps`, or `toolCalls` as one step), each step makes that
 * step's tool calls (the AI SDK runs the product's tools for real); then a step writes the output,
 * text word by word or typed output as JSON, with the fixture's usage. A step that may not call
 * tools (none given, or the loop's last step) writes, after the pages it cites (`sources`). A
 * fixture that `fails` fails instead.
 */
export function fixtureModel(fixture: Fixture, modelId: string): ModelV4 {
  const toolSteps = fixture.toolSteps ?? (fixture.toolCalls ? [fixture.toolCalls] : []);
  // Text word by word; typed output as JSON, in one piece.
  const pieces =
    typeof fixture.output === 'string'
      ? words(fixture.output)
      : [JSON.stringify(fixture.output ?? null)];
  // The pages a research answer cites, as a provider's search reports them, before its text.
  const sources = (fixture.sources ?? []).map(
    ({ url, title }, i): Part => ({
      type: 'source',
      sourceType: 'url',
      id: `fixture-source-${i}`,
      url,
      ...(title ? { title } : {}),
    }),
  );
  let step = 0;
  return {
    specificationVersion: 'v4',
    provider: 'fixture',
    modelId,
    supportedUrls: {},
    doGenerate: () => Promise.reject(new Error('Fixtures replay as streams')),
    async doStream(options) {
      if (fixture.fails) return failing(fixture.fails, options.abortSignal);
      const n = step++;
      const toolCalls = toolSteps[n] ?? [];
      const mayCall = Boolean(options.tools?.length) && options.toolChoice?.type !== 'none';
      const parts: Part[] =
        mayCall && toolCalls.length > 0
          ? [
              ...toolCalls.map(
                (call, i): Part => ({
                  type: 'tool-call',
                  toolCallId: `fixture-${n}-${i}`,
                  toolName: call.tool,
                  input: JSON.stringify(call.input),
                }),
              ),
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: undefined },
                usage: usageOf(undefined),
              },
            ]
          : [
              ...sources,
              { type: 'text-start', id: 'text' },
              ...pieces.map((delta): Part => ({ type: 'text-delta', id: 'text', delta })),
              { type: 'text-end', id: 'text' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: undefined },
                usage: usageOf(fixture.usage),
              },
            ];
      let next = 0;
      const stream = new ReadableStream<Part>({
        async pull(controller) {
          // One part per tick, as a provider's stream arrives: an abort lands between words.
          await new Promise((resolve) => setTimeout(resolve, 0));
          const part = parts[next++];
          if (part) controller.enqueue(part);
          else controller.close();
        },
      });
      return { stream };
    },
  };
}
