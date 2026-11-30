// Test-only: an app with the AI gateway on, its class clearing Anthropic and OpenAI only, the
// gateway's fixtures, an Owner who makes keys, and a log that keeps every line. Made-up IDs only.
import { randomBytes } from 'node:crypto';
import { inspect } from 'node:util';
import { defineProduct } from '@buffcore/config';
import { migrateUp, uuidv7 } from '@buffcore/db';
import { createTestDatabase } from '@buffcore/db/testing';
import {
  type Actor,
  type App,
  createApp,
  createServer,
  type FastifyInstance,
  fakeHttp,
} from '@buffcore/server';
import { clearTestRedis, testEnv, trackTestRedis } from '@buffcore/server/testing';
import type { AiConfig, Fixture } from '../../ai/config.ts';
import { createKey } from '../../connect/api-keys.ts';
import { closeAuth } from '../../identity/auth.ts';
import { Operator } from '../../identity/entities.ts';
import { buffcoreModules } from '../../index.ts';
import type { GatewayLimits } from '../config.ts';

export const OWNER = uuidv7();
export const OWNER_ACTOR: Actor = { kind: 'operator', id: OWNER, roles: ['owner'] };

/** Cleared for the class, and answering. */
export const MODEL = 'anthropic/claude-haiku-5-5';
/** Cleared for the class, and failing before any output (its fixture). */
export const FAILING = 'openai/gpt-6-luna';
/** Cleared for the class, and silent until its time limit (its fixture). */
export const SILENT = 'openai/gpt-5-mini-2025-08-07';
/** In the catalog, but not cleared for the gateway's class. */
export const UNCLEARED = 'google-vertex/gemini-3.6-flash';

/** What a caller writes: none of it may reach a log line. */
export const SECRET_PHRASE = 'the-violet-lighthouse-question';

export const WEATHER_TOOL = {
  type: 'function' as const,
  function: {
    name: 'get_weather',
    description: 'The weather in a city.',
    parameters: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] },
  },
};

export const FORECAST_FORMAT = {
  type: 'json_schema' as const,
  json_schema: {
    name: 'forecast',
    schema: {
      type: 'object',
      properties: { city: { type: 'string' }, sky: { type: 'string' } },
      required: ['city', 'sky'],
    },
  },
};

const fixtures: Fixture[] = [
  { model: 'gpt-6-luna', fails: 'error', output: null },
  { model: 'gpt-5-mini-2025-08-07', fails: 'timeout', output: null },
  { when: { response_format: FORECAST_FORMAT }, output: { city: 'Lisbon', sky: 'sunny' } },
  // With tools offered, the model calls one; without, it writes.
  {
    output: 'Hello from the gateway.',
    toolCalls: [{ tool: 'get_weather', input: { city: 'Lisbon' } }],
    usage: { inputTokens: 12, outputTokens: 5 },
  },
];

const ai: AiConfig = {
  classes: {
    open: { providers: ['anthropic', 'openai'] },
    kids: { providers: ['google-vertex'] },
  },
  profiles: {},
  fixtures: { 'ai.gateway': fixtures },
};

/** A logger that keeps every line, at every level, as written. */
function recorder(lines: string[]) {
  const make = (bindings: object): Record<string, unknown> => {
    const at =
      (level: string) =>
      (...args: unknown[]) =>
        void lines.push(inspect([level, bindings, ...args], { depth: 10 }));
    return {
      level: 'trace',
      ...Object.fromEntries(
        ['fatal', 'error', 'warn', 'info', 'debug', 'trace'].map((l) => [l, at(l)]),
      ),
      silent: () => undefined,
      child: (more: object) => make({ ...bindings, ...more }),
    };
  };
  return make({});
}

export interface GatewayTest {
  app: App;
  server: FastifyInstance;
  lines: string[];
  /** Makes a key as the Owner: the key itself, and its ID. */
  makeKey(kind?: 'gateway' | 'api'): Promise<{ id: string; secret: string }>;
  close(): Promise<void>;
}

export async function gatewayTest(limits?: Partial<GatewayLimits>): Promise<GatewayTest> {
  const db = await createTestDatabase(process.env.DATABASE_URL);
  const product = defineProduct({
    name: 'gateway',
    buffcore: '0.6.0',
    platforms: ['web'],
    locales: ['en', 'es'],
    features: ['ai', 'api-keys', 'ai-gateway'],
  });
  const lines: string[] = [];
  const modules = [
    ...buffcoreModules(product, {
      ai,
      aiGateway: { class: 'open', ...(limits ? { limits } : {}) },
    }),
  ];
  const keyPrefix = `${testEnv().APE_REDIS_PREFIX ?? ''}test:${randomBytes(4).toString('hex')}:`;
  const app = await createApp({
    product,
    env: testEnv({ DATABASE_URL: db.url }),
    modules,
    http: fakeHttp(),
    logger: recorder(lines) as never,
    keyPrefix,
  });
  trackTestRedis(app.redis, keyPrefix);
  await migrateUp(app.orm.em.fork(), app.migrationSets());
  const server = await createServer(app);
  await server.ready();
  const em = app.orm.em.fork();
  em.create(Operator, { userId: OWNER, roles: ['owner'] });
  await em.flush();
  return {
    app,
    server,
    lines,
    async makeKey(kind = 'gateway') {
      const ctx = app.ctx({ actor: OWNER_ACTOR });
      const input =
        kind === 'gateway'
          ? { kind, name: 'Another app', expiresInDays: 30 }
          : { kind, name: 'A script', roles: ['owner'], expiresInDays: 30 };
      const made = await createKey(ctx, input);
      return { id: made.key.id, secret: made.secret };
    },
    async close() {
      await server.close();
      await clearTestRedis(app.redis);
      await closeAuth(app);
      await app.close();
      await db.drop();
    },
  };
}
