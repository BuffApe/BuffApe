// The gate's check: the AI SDK's OpenAI client, as another app would use it, pointed at the
// gateway over a real socket with a gateway key. Fixtures only; made-up keys and words.
import type { AddressInfo } from 'node:net';
// biome-ignore lint/style/noRestrictedImports: another app's OpenAI client, calling the gateway.
import { createOpenAI } from '@ai-sdk/openai';
// biome-ignore lint/style/noRestrictedImports: another app's side of the call, not BuffCore's.
import { APICallError, generateText, jsonSchema, streamText, tool } from 'ai';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setSwitch } from '../ops/switches.ts';
import { type GatewayTest, gatewayTest, MODEL, OWNER_ACTOR, UNCLEARED } from './test/app.ts';

describe('the AI SDK’s OpenAI client, pointed at the gateway', () => {
  let g: GatewayTest;
  let key: { id: string; secret: string };
  let baseURL: string;
  const model = (name = MODEL, apiKey = key.secret) => createOpenAI({ baseURL, apiKey }).chat(name);
  /** The error a call ends with, as the client reports it. */
  const refusal = (name: string, apiKey?: string) =>
    generateText({ model: model(name, apiKey), prompt: 'Hi', maxRetries: 0 }).then(
      () => undefined,
      (e: unknown) => e,
    );

  beforeAll(async () => {
    g = await gatewayTest();
    key = await g.makeKey();
    await g.server.listen({ port: 0, host: '127.0.0.1' });
    const { port } = g.server.server.address() as AddressInfo;
    baseURL = `http://127.0.0.1:${port}/v1/gateway`;
  });
  afterAll(async () => {
    await g?.close();
  });

  it('gets a completion', async () => {
    const answer = await generateText({ model: model(), prompt: 'Say hello.', maxRetries: 0 });
    expect(answer.text).toBe('Hello from the gateway.');
    expect(answer.finishReason).toBe('stop');
    expect(answer.usage).toMatchObject({ inputTokens: 12, outputTokens: 5 });
    expect(answer.response.modelId).toBe(MODEL);
  });

  it('gets a streamed completion', async () => {
    const result = streamText({ model: model(), prompt: 'Say hello.', maxRetries: 0 });
    const pieces: string[] = [];
    for await (const piece of result.textStream) pieces.push(piece);
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.join('')).toBe('Hello from the gateway.');
    expect(await result.finishReason).toBe('stop');
  });

  it('gets a tool call back, streamed or not, to run itself', async () => {
    const tools = {
      get_weather: tool({
        description: 'The weather in a city.',
        inputSchema: jsonSchema<{ city: string }>({
          type: 'object',
          properties: { city: { type: 'string' } },
          required: ['city'],
        }),
      }),
    };
    const prompt = 'What is the weather in Lisbon?';
    const streamed = streamText({ model: model(), prompt, tools, maxRetries: 0 });
    expect(await streamed.toolCalls).toMatchObject([
      { toolName: 'get_weather', input: { city: 'Lisbon' } },
    ]);
    expect(await streamed.finishReason).toBe('tool-calls');
    const whole = await generateText({ model: model(), prompt, tools, maxRetries: 0 });
    expect(whole.toolCalls).toMatchObject([{ toolName: 'get_weather', input: { city: 'Lisbon' } }]);
  });

  it('is refused a model its class doesn’t clear, an API key and a revoked key', async () => {
    const uncleared = await refusal(UNCLEARED);
    expect(APICallError.isInstance(uncleared)).toBe(true);
    expect(uncleared).toMatchObject({ statusCode: 403 });
    expect((uncleared as Error).message).toContain('not cleared for the "open" class');

    const api = await g.makeKey('api');
    const revoked = await g.makeKey();
    const em = g.app.orm.em.fork();
    await em.execute('update api_keys set revoked_at = now() where id = ?', [revoked.id]);
    for (const secret of [api.secret, revoked.secret]) {
      const refused = await refusal(MODEL, secret);
      expect(APICallError.isInstance(refused)).toBe(true);
      expect(refused).toMatchObject({ statusCode: 401 });
    }
  });

  it('is refused while the purpose is switched off', async () => {
    const ctx = g.app.ctx({ actor: OWNER_ACTOR });
    await setSwitch(ctx, 'ai.gateway', true);
    try {
      expect(await refusal(MODEL)).toMatchObject({ statusCode: 503 });
    } finally {
      await setSwitch(ctx, 'ai.gateway', false);
    }
  });
});
