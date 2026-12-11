/**
 * Every ACP message in a turn's record, checked against the SDK's own Zod schemas (its generated
 * `zod.gen.js`, which the package doesn't export, so it is loaded by path). Tests only.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

type Schema = { safeParse(value: unknown): { success: boolean; error?: unknown } };
type Schemas = Record<string, Schema>;

const main = createRequire(import.meta.url).resolve('@agentclientprotocol/sdk');
const schemas = (await import(
  new URL('../schema/zod.gen.js', pathToFileURL(main)).href
)) as Schemas;

/** Each method's params and result schemas, by name in `zod.gen.js`. */
const METHODS: Record<string, [string, string | null]> = {
  initialize: ['zInitializeRequest', 'zInitializeResponse'],
  authenticate: ['zAuthenticateRequest', 'zAuthenticateResponse'],
  'auth/status': ['zAuthStatusRequest', 'zAuthStatusResponse'],
  'session/new': ['zNewSessionRequest', 'zNewSessionResponse'],
  'session/load': ['zLoadSessionRequest', 'zLoadSessionResponse'],
  'session/resume': ['zResumeSessionRequest', 'zResumeSessionResponse'],
  'session/set_mode': ['zSetSessionModeRequest', 'zSetSessionModeResponse'],
  'session/set_config_option': [
    'zSetSessionConfigOptionRequest',
    'zSetSessionConfigOptionResponse',
  ],
  'session/prompt': ['zPromptRequest', 'zPromptResponse'],
  'session/cancel': ['zCancelNotification', null],
  'session/request_permission': ['zRequestPermissionRequest', 'zRequestPermissionResponse'],
  'session/update': ['zSessionNotification', null],
};

interface Message {
  id?: unknown;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code?: unknown; message?: unknown };
}

/** The problems found, one sentence each; empty when every message fits its schema. */
export function schemaProblems(recordPath: string): string[] {
  const problems: string[] = [];
  const pending = new Map<string, string>();
  const check = (name: string | null | undefined, value: unknown, what: string) => {
    if (!name) return;
    const schema = schemas[name];
    if (!schema) return void problems.push(`no schema ${name}`);
    const parsed = schema.safeParse(value ?? {});
    if (!parsed.success) problems.push(`${what} fails ${name}: ${JSON.stringify(value)}`);
  };
  const lines = readFileSync(recordPath, 'utf8').split('\n').filter(Boolean);
  for (const line of lines) {
    const entry = JSON.parse(line) as { dir?: 'in' | 'out'; message?: Message };
    if (!entry.dir || !entry.message) continue;
    const message = entry.message;
    if (message.method) {
      const known = METHODS[message.method];
      if (!known) {
        problems.push(`unknown method ${message.method}`);
        continue;
      }
      check(known[0], message.params, message.method);
      if ('id' in message)
        pending.set(`${entry.dir}:${JSON.stringify(message.id)}`, message.method);
      continue;
    }
    const asker = entry.dir === 'in' ? 'out' : 'in';
    const method = pending.get(`${asker}:${JSON.stringify(message.id)}`);
    if (!method) {
      problems.push(`an answer to no request: ${JSON.stringify(message)}`);
      continue;
    }
    if (message.error) {
      if (typeof message.error.code !== 'number' || typeof message.error.message !== 'string')
        problems.push(`a malformed error for ${method}`);
    } else check(METHODS[method]?.[1], message.result, `${method} answer`);
  }
  return problems;
}
