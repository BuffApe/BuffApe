// The AI gateway over HTTP, through its routes: answers in OpenAI's shapes, refusals in OpenAI's
// error shape, the models a key may name, hand-over before any output, and one `ai_calls` row per
// attempt naming the key. Fixtures only; made-up keys and words.

import { actAs } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setSwitch } from '../ops/switches.ts';
import {
  FAILING,
  FORECAST_FORMAT,
  type GatewayTest,
  gatewayTest,
  MODEL,
  OWNER_ACTOR,
  SECRET_PHRASE,
  SILENT,
  UNCLEARED,
  WEATHER_TOOL,
} from './test/app.ts';

type Row = Record<string, unknown>;

describe('the AI gateway over HTTP', () => {
  let g: GatewayTest;
  let key: { id: string; secret: string };
  const bearer = (secret: string) => ({ authorization: `Bearer ${secret}` });
  const ask = (
    payload: Record<string, unknown>,
    headers: Record<string, string> = bearer(key.secret),
  ) => g.server.inject({ method: 'POST', url: '/v1/gateway/chat/completions', payload, headers });
  const hello = {
    model: MODEL,
    messages: [{ role: 'user', content: `Say hello. ${SECRET_PHRASE}` }],
  };
  const rows = (keyId = key.id): Promise<Row[]> =>
    g.app.orm.em
      .fork()
      .execute(`select * from ai_calls where refs->>'gatewayKey' = ? order by id`, [keyId]);
  const openAiError = (body: unknown, code: string) =>
    expect(body).toEqual({
      error: {
        message: expect.any(String),
        type: expect.any(String),
        param: null,
        code,
      },
    });

  beforeAll(async () => {
    g = await gatewayTest();
    key = await g.makeKey();
  });
  afterAll(async () => {
    await g?.close();
  });

  it('answers a chat completion in OpenAI’s shape, and logs it under the key', async () => {
    const res = await ask(hello);
    expect(res.statusCode).toBe(200);
    // Rate-limited per key, as any credential is.
    expect(res.headers['x-ratelimit-limit']).toBeDefined();
    expect(res.json()).toEqual({
      id: expect.stringMatching(/^chatcmpl-/),
      object: 'chat.completion',
      created: expect.any(Number),
      model: MODEL,
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: 'Hello from the gateway.' },
          finish_reason: 'stop',
        },
      ],
      usage: { prompt_tokens: 12, completion_tokens: 5, total_tokens: 17 },
    });
    const [row] = await rows();
    expect(row).toMatchObject({
      purpose: 'ai.gateway',
      provider: 'anthropic',
      model: 'claude-haiku-5-5',
      status: 'ok',
      fallback_used: false,
      refs: { gatewayKey: key.id },
      request_id: res.json().id.replace('chatcmpl-', ''),
      input: { messages: hello.messages },
      output: 'Hello from the gateway.',
    });
    expect(Number(row?.cost_micro_usd)).toBeGreaterThan(0);
  });

  it('lists the models its class clears, for a gateway key only', async () => {
    const res = await g.server.inject({ url: '/v1/gateway/models', headers: bearer(key.secret) });
    expect(res.statusCode).toBe(200);
    const ids = res.json().data.map((m: { id: string }) => m.id);
    expect(ids).toContain(MODEL);
    expect(ids).toContain(FAILING);
    expect(ids.some((id: string) => id.startsWith('google-vertex/'))).toBe(false);
    expect(res.json().data[0]).toEqual({
      id: ids[0],
      object: 'model',
      created: 0,
      owned_by: 'anthropic',
    });
    const none = await g.server.inject({ url: '/v1/gateway/models' });
    expect(none.statusCode).toBe(401);
    openAiError(none.json(), 'invalid_api_key');
  });

  it('refuses an API key, a revoked key and no key, in OpenAI’s error shape', async () => {
    const api = await g.makeKey('api');
    const revoked = await g.makeKey();
    await g.app.orm.em
      .fork()
      .execute('update api_keys set revoked_at = now() where id = ?', [revoked.id]);
    const tries: Record<string, string>[] = [
      { 'x-api-key': api.secret },
      bearer(api.secret),
      bearer(revoked.secret),
      {},
      // A person signed in is no gateway key either.
      actAs(OWNER_ACTOR),
    ];
    for (const headers of tries) {
      const res = await ask(hello, headers);
      expect(res.statusCode).toBe(401);
      expect(res.json().error).toMatchObject({
        type: 'authentication_error',
        code: 'invalid_api_key',
      });
    }
    expect(await rows(api.id)).toEqual([]);
    expect(await rows(revoked.id)).toEqual([]);
  });

  it('refuses a model its class doesn’t clear, with the reason, and logs the refusal', async () => {
    const res = await ask({ ...hello, model: UNCLEARED });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toMatchObject({ type: 'permission_error', code: 'model_not_allowed' });
    expect(res.json().error.message).toContain('google-vertex is not cleared for the "open" class');
    const refused = (await rows()).at(-1);
    expect(refused).toMatchObject({ status: 'refused', provider: 'google-vertex' });
    // Named beside a cleared one, it is skipped: the cleared one answers, and only it runs.
    const before = (await rows()).length;
    const skipped = await ask({ ...hello, model: UNCLEARED, models: [MODEL] });
    expect(skipped.json().model).toBe(MODEL);
    expect((await rows()).slice(before).map((r) => r.provider)).toEqual(['anthropic']);
  });

  it('refuses a name outside the catalog, and a request it can’t read', async () => {
    const unknown = await ask({ ...hello, model: 'anthropic/claude-latest' });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json().error).toMatchObject({ code: 'model_not_found', param: 'model' });
    const bad = await ask({ model: MODEL, messages: [] });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error).toMatchObject({
      type: 'invalid_request_error',
      code: 'invalid_request',
      param: 'messages',
    });
    const many = await ask({ ...hello, models: [FAILING, UNCLEARED, 'openai/gpt-6.1-sol'] });
    expect(many.json().error).toMatchObject({ code: 'invalid_request', param: 'models' });
    const orphan = await ask({
      model: MODEL,
      messages: [
        { role: 'user', content: 'Hi' },
        { role: 'tool', tool_call_id: 'call_9', content: '18°C' },
      ],
    });
    expect(orphan.json().error).toMatchObject({
      code: 'invalid_request',
      param: 'messages[1].tool_call_id',
    });
    const notJson = await g.server.inject({
      method: 'POST',
      url: '/v1/gateway/chat/completions',
      headers: { ...bearer(key.secret), 'content-type': 'application/json' },
      payload: '{"model":',
    });
    expect(notJson.statusCode).toBe(400);
    openAiError(notJson.json(), 'invalid_request');
  });

  it('hands over to the next model when one fails before any output', async () => {
    const before = (await rows()).length;
    const res = await ask({ ...hello, model: FAILING, models: [MODEL] });
    expect(res.statusCode).toBe(200);
    expect(res.json().model).toBe(MODEL);
    expect((await rows()).slice(before)).toMatchObject([
      { provider: 'openai', model: 'gpt-6-luna', status: 'error', fallback_used: true },
      { provider: 'anthropic', model: 'claude-haiku-5-5', status: 'ok', fallback_used: false },
    ]);
    // With none left, the failure is the caller's to see.
    const failed = await ask({ ...hello, model: FAILING });
    expect(failed.statusCode).toBe(502);
    expect(failed.json().error).toMatchObject({ type: 'server_error', code: 'model_failed' });
    const streamed = await ask({ ...hello, model: FAILING, stream: true });
    expect(streamed.statusCode).toBe(502);
    expect(streamed.headers['content-type']).toMatch(/json/);
  });

  it('returns the model’s tool calls to the caller, and takes their results back', async () => {
    const res = await ask({ ...hello, tools: [WEATHER_TOOL] });
    expect(res.json().choices[0]).toEqual({
      index: 0,
      message: {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: expect.any(String),
            type: 'function',
            function: { name: 'get_weather', arguments: '{"city":"Lisbon"}' },
          },
        ],
      },
      finish_reason: 'tool_calls',
    });
    const call = res.json().choices[0].message.tool_calls[0];
    expect((await rows()).at(-1)).toMatchObject({
      status: 'ok',
      steps: [{ toolCalls: [{ tool: 'get_weather', input: { city: 'Lisbon' } }] }],
    });
    // The caller ran it, and sends the result back.
    const answered = await ask({
      model: MODEL,
      messages: [
        ...hello.messages,
        { role: 'assistant', content: null, tool_calls: [call] },
        { role: 'tool', tool_call_id: call.id, content: '18°C and sunny' },
      ],
    });
    expect(answered.json().choices[0].message.content).toBe('Hello from the gateway.');
  });

  it('writes structured output as JSON text', async () => {
    const res = await ask({ ...hello, response_format: FORECAST_FORMAT });
    expect(JSON.parse(res.json().choices[0].message.content)).toEqual({
      city: 'Lisbon',
      sky: 'sunny',
    });
  });

  it('streams server-sent events in OpenAI’s chunks, with the usage when asked', async () => {
    const res = await ask({ ...hello, stream: true, stream_options: { include_usage: true } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/event-stream/);
    expect(res.headers['x-request-id']).toEqual(expect.any(String));
    const events = res.body.split('\n\n').filter(Boolean);
    expect(events.at(-1)).toBe('data: [DONE]');
    const chunks = events.slice(0, -1).map((e) => JSON.parse(e.replace(/^data: /, '')));
    expect(chunks[0]).toMatchObject({
      object: 'chat.completion.chunk',
      model: MODEL,
      choices: [{ index: 0, delta: { role: 'assistant' }, finish_reason: null }],
    });
    const text = chunks.map((c) => c.choices[0]?.delta.content ?? '').join('');
    expect(text).toBe('Hello from the gateway.');
    expect(chunks.at(-2).choices[0]).toEqual({ index: 0, delta: {}, finish_reason: 'stop' });
    expect(chunks.at(-1)).toMatchObject({ choices: [], usage: { total_tokens: 17 } });
    expect(new Set(chunks.map((c) => c.id)).size).toBe(1);
  });

  it('streams a tool call whole', async () => {
    const res = await ask({ ...hello, stream: true, tools: [WEATHER_TOOL] });
    const chunks = res.body
      .split('\n\n')
      .filter((e) => e.startsWith('data: {'))
      .map((e) => JSON.parse(e.slice(6)));
    expect(chunks.find((c) => c.choices[0].delta.tool_calls)?.choices[0].delta.tool_calls).toEqual([
      {
        index: 0,
        id: expect.any(String),
        type: 'function',
        function: { name: 'get_weather', arguments: '{"city":"Lisbon"}' },
      },
    ]);
    expect(chunks.at(-1).choices[0].finish_reason).toBe('tool_calls');
  });

  it('refuses every call while the purpose is switched off, and logs each', async () => {
    const ctx = g.app.ctx({ actor: OWNER_ACTOR });
    await setSwitch(ctx, 'ai.gateway', true);
    try {
      const res = await ask(hello);
      expect(res.statusCode).toBe(503);
      expect(res.json().error).toMatchObject({ type: 'server_error', code: 'switched_off' });
      expect((await rows()).at(-1)).toMatchObject({ status: 'killed' });
    } finally {
      await setSwitch(ctx, 'ai.gateway', false);
    }
    expect((await ask(hello)).statusCode).toBe(200);
  });

  it('shows each key’s spend this month to the Owner', async () => {
    const other = await g.makeKey();
    const url = '/v1/admin/gateway/spend';
    const res = await g.server.inject({
      url,
      headers: actAs(OWNER_ACTOR),
    });
    expect(res.statusCode).toBe(200);
    const spent = (await rows()).reduce((sum, r) => sum + Number(r.cost_micro_usd), 0);
    expect(res.json()).toEqual({ spend: { [key.id]: spent } });
    expect(res.json().spend[other.id]).toBeUndefined();
    expect((await g.server.inject({ url, headers: bearer(key.secret) })).statusCode).toBe(401);
  });

  it('keeps what callers write out of every log line', async () => {
    expect(g.lines.length).toBeGreaterThan(0);
    expect(g.lines.join('\n')).not.toContain(SECRET_PHRASE);
    expect(g.lines.join('\n')).not.toContain(key.secret);
  });
});

describe('the gateway’s limits', () => {
  let g: GatewayTest;
  let key: { id: string; secret: string };
  const ask = (models: string[] = []) =>
    g.server.inject({
      method: 'POST',
      url: '/v1/gateway/chat/completions',
      payload: { model: models[0] ?? MODEL, models, messages: [{ role: 'user', content: 'Hi' }] },
      headers: { authorization: `Bearer ${key.secret}` },
    });
  const statuses = async () =>
    (
      await g.app.orm.em
        .fork()
        .execute<{ status: string }[]>(
          `select status from ai_calls where purpose = 'ai.gateway' order by id`,
        )
    ).map((r) => r.status);

  beforeAll(async () => {
    g = await gatewayTest({ dailyCapMicroUsd: 1, timeoutMs: 300 });
    key = await g.makeKey();
  });
  afterAll(async () => {
    await g?.close();
  });

  it('stops a silent model at the time limit, and hands over', async () => {
    const res = await ask([SILENT, MODEL]);
    expect(res.statusCode).toBe(200);
    expect(res.json().model).toBe(MODEL);
    expect(await statuses()).toEqual(['timeout', 'ok']);
  });

  it('refuses calls once the day’s spend reaches the daily cap, and opens one alert', async () => {
    for (const _ of [1, 2]) {
      const capped = await ask();
      expect(capped.statusCode).toBe(429);
      expect(capped.json().error).toMatchObject({
        type: 'insufficient_quota',
        code: 'daily_cap_reached',
      });
    }
    expect(await statuses()).toEqual(['timeout', 'ok', 'capped', 'capped']);
    const alerts = await g.app.orm.em
      .fork()
      .execute(`select * from inbox_items where ref = 'daily_cap:ai.gateway'`);
    expect(alerts).toHaveLength(1);
  });
});
