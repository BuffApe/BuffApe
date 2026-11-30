// The gate's AI gateway step: the Owner makes a gateway key; the AI SDK's OpenAI client, pointed at
// the playground's gateway with it, streams the fixture's completion and gets a tool call back; a
// model the gateway's class doesn't clear is refused in OpenAI's shape; the calls show under the key.
import { GATEWAY } from '../../apps/playground/src/fixtures.ts';
import { check, type Result, result } from '../gate-v05/result.ts';
import { aiSdk } from './clients.ts';
import type { Stack } from './stack.ts';

const MODEL = 'anthropic/claude-haiku-5-5';
/** In BuffCore's catalog, but Google isn't cleared for the playground's `gateway` class. */
const UNCLEARED = 'google-vertex/gemini-3.5-flash-lite';

/** 4. A gateway key, a streamed completion and a tool call, a refusal, the spend under the key. */
export async function gateway(s: Stack): Promise<Result> {
  const r = result();
  const sdk = await aiSdk();
  const made = await s.owner('POST', '/v1/admin/api-keys', {
    kind: 'gateway',
    name: 'Gate app',
    expiresInDays: 30,
  });
  check(r, made.status === 200, `making a gateway key answered ${made.status}`);
  const { key, secret } = made.json ?? {};
  r.measured.key = { kind: key?.kind, prefix: String(secret ?? '').slice(0, 6) };
  const model = (name: string) =>
    sdk.createOpenAI({ baseURL: `${s.api}/v1/gateway`, apiKey: secret }).chat(name);

  const streamed = sdk.streamText({ model: model(MODEL), prompt: 'Say hello.', maxRetries: 0 });
  const pieces: string[] = [];
  for await (const piece of streamed.textStream) pieces.push(piece);
  r.measured.streamed = { pieces: pieces.length, text: pieces.join('') };
  check(r, pieces.length > 1 && pieces.join('') === GATEWAY.text, 'a completion streams');

  const tools = {
    get_weather: sdk.tool({
      description: 'The weather in a city.',
      inputSchema: sdk.jsonSchema({
        type: 'object',
        properties: { city: { type: 'string' } },
        required: ['city'],
      }),
    }),
  };
  const asked = sdk.streamText({
    model: model(MODEL),
    prompt: 'What is the weather in Lisbon?',
    tools,
    maxRetries: 0,
  });
  const calls = await asked.toolCalls;
  r.measured.toolCalls = calls.map((c: { toolName: string; input: unknown }) => [
    c.toolName,
    c.input,
  ]);
  check(
    r,
    calls[0]?.toolName === 'get_weather' && calls[0]?.input?.city === 'Lisbon',
    'a tool call',
  );

  const refused = await sdk
    .generateText({ model: model(UNCLEARED), prompt: 'Hi', maxRetries: 0 })
    .then(
      () => null,
      (e: { statusCode?: number; message?: string }) => e,
    );
  r.measured.uncleared = { status: refused?.statusCode, message: refused?.message };
  check(r, refused?.statusCode === 403, 'a model the class doesn’t clear is refused');
  const listed = await s.call('GET', '/v1/gateway/models', { authorization: `Bearer ${secret}` });
  const ids: string[] = (listed.json?.data ?? []).map((m: { id: string }) => m.id);
  check(
    r,
    ids.includes(MODEL) && !ids.includes(UNCLEARED),
    'models lists only what the class clears',
  );

  const rows = await s.sql<{ status: string }>(
    "select status from ai_calls where purpose = 'ai.gateway' and refs->>'gatewayKey' = ?",
    [key?.id],
  );
  r.measured.calls = rows.map((row) => row.status);
  check(r, rows.length >= 2, 'the calls show under the key');
  const spend = await s.owner('GET', '/v1/admin/gateway/spend');
  r.measured.spendMicroUsd = spend.json?.spend?.[key?.id];
  check(r, (spend.json?.spend?.[key?.id] ?? 0) > 0, "the key's spend this month shows");
  return r;
}
