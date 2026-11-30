import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AI_STATUSES, CallCheck } from '@buffcore/contracts/ai';
import { uuidv7 } from '@buffcore/db';
import { type Ctx, type PurposeDef, redact } from '@buffcore/server';
import type { AiConfig, CandidateSpec, Fixture } from './config.ts';
import { AiCall, type CallStep } from './entities.ts';
import { catalogPrices } from './models.ts';

/** What every call (`run` and `stream`) shares: the purpose, the input check, the prompt, the row. */

/** No answer from AI and no fallback: the caller decides what to do. Tests get this when a fixture is missing. */
export class AiUnavailable extends Error {
  override name = 'AiUnavailable';
}

/** The input carried something a model must never see. */
export class AiInputRejected extends Error {
  override name = 'AiInputRejected';
}

export type Status = (typeof AI_STATUSES)[number];

export function findPurpose(ctx: Ctx, key: string): PurposeDef {
  const purpose = ctx.app.modules.flatMap((m) => m.purposes ?? []).find((p) => p.key === key);
  if (!purpose) throw new Error(`Undeclared AI purpose "${key}"`);
  return purpose;
}

/**
 * `APE_AI_MODE=record`: save each live answer to `.ape/ai-fixtures/<purpose>.json`, to review
 * and copy into the product's fixtures. Inputs are never saved; add a `when` by hand if needed.
 */
export async function recordFixture(purpose: string, fixture: Fixture): Promise<void> {
  const dir = join(process.cwd(), '.ape', 'ai-fixtures');
  await mkdir(dir, { recursive: true });
  const file = join(dir, `${purpose}.json`);
  const existing = (await readFile(file, 'utf8').then(JSON.parse, () => [])) as Fixture[];
  await writeFile(file, JSON.stringify([...existing, fixture], null, 2));
}

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,}/;
/** Digits joined by spaces, dots, dashes or brackets. */
const DIGIT_RUN = /\d[\d\s().-]*/g;
/**
 * Never inside a phone number, so each ends a run: a line break, a dash with spaces around it
 * (subtraction: 45 - 12 - 8), a time (10:30) and a record ID (its digits can look like a phone).
 */
const ENDS_RUN =
  /\n|\s-\s|\b\d{1,2}:\d{2}\b|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

/**
 * A phone number is a run of 10 or more digits: 301-555-0123, (301) 555-0123, 301.555.0123,
 * +1 301 555 0123, +44 20 7946 0958. Arithmetic (2.5 - 1.25) and dates (2026-10-13) hold fewer.
 */
const hasPhone = (text: string) =>
  (text.replace(ENDS_RUN, '|').match(DIGIT_RUN) ?? []).some(
    (run) => run.replace(/\D/g, '').length >= 10,
  );

/** A forbidden value as a whole word, in any case: the name "Sam" is in "Sam's", never in "same". */
const wholeWord = (value: string) =>
  new RegExp(
    `(?<![\\p{L}\\p{N}])${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`,
    'iu',
  );

/** A runtime check: no email address, phone number or forbidden value (such as a name) in any text. */
export function checkInput(input: unknown, forbidden: readonly string[]): void {
  const texts: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === 'string') texts.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(input);
  const words = forbidden.filter((value) => value.trim()).map(wholeWord);
  for (const text of texts) {
    if (EMAIL.test(text) || hasPhone(text))
      throw new AiInputRejected('Input contains contact details');
    if (words.some((word) => word.test(text)))
      throw new AiInputRejected('Input contains a forbidden value');
  }
}

/** Text as fixtures compare it: no case, punctuation or extra spaces ("Less than one half." → "less than one half"). */
const loose = (text: string) =>
  text.toLowerCase().replace(/\p{P}/gu, '').replace(/\s+/g, ' ').trim();

/**
 * Whether a fixture's `when` matches the input: each key's value exactly, except a string, which
 * matches loosely (spoken text as a recognizer writes it).
 */
export const matches = (when: Record<string, unknown> | undefined, input: unknown): boolean =>
  !when ||
  Object.entries(when).every(([k, v]) => {
    const got = (input as Record<string, unknown>)?.[k];
    return typeof v === 'string' && typeof got === 'string'
      ? loose(got) === loose(v)
      : JSON.stringify(got) === JSON.stringify(v);
  });

/** The system instructions (by the profile's version) and the user prompt built from the typed input. */
export function promptFor(
  purpose: PurposeDef,
  spec: Pick<CandidateSpec, 'instructions'>,
  input: unknown,
  locale: string,
): { system: string; prompt: string } {
  return {
    system: `${purpose.instructions?.[spec.instructions] ?? ''}\n\nWrite for a reader whose language is ${locale}.`,
    prompt: purpose.prompt ? purpose.prompt(input, { locale }) : JSON.stringify(input),
  };
}

export interface CallLog {
  purpose: string;
  version: number;
  /** The candidate that ran, with its profile's settings. */
  spec: CandidateSpec;
  /** The model that served the call, as the provider reported it; else the candidate's model. */
  servedModel?: string | undefined;
  /** The cost the runtime reported, which the row keeps instead of pricing the tokens. */
  reportedCostMicroUsd?: number | undefined;
  status: Status;
  fallbackUsed: boolean;
  locale: string;
  input: unknown;
  output: unknown;
  steps?: CallStep[];
  usage: { inputTokens: number; outputTokens: number };
  started: number;
  personId?: string | undefined;
  refs?: Record<string, string> | undefined;
  error?: string | undefined;
}

/**
 * USD per million tokens for a call (no provider BuffCore calls reports a cost): the product's
 * price, else the catalog's; each for the model that served it, else the candidate's model.
 */
const pricesFor = (config: AiConfig, spec: CandidateSpec, served: string) =>
  config.prices?.[served] ??
  config.prices?.[spec.model] ??
  catalogPrices(spec.provider, served) ??
  catalogPrices(spec.provider, spec.model);

/**
 * Write the call's one `ai_calls` row: the model that served it, payloads redacted, its cost (the
 * runtime's reported cost where it gives one, as the Claude Agent SDK does; else `pricesFor`), the
 * person pseudonymous.
 */
export async function logCall(ctx: Ctx, config: AiConfig, call: CallLog): Promise<string> {
  const { spec, usage } = call;
  const model = call.servedModel || spec.model;
  const price = pricesFor(config, spec, model);
  const costMicroUsd =
    call.reportedCostMicroUsd ??
    (price ? Math.round(usage.inputTokens * price.input + usage.outputTokens * price.output) : 0);
  const callId = uuidv7();
  await ctx.app.orm.em.fork().insert(AiCall, {
    id: callId,
    at: new Date(),
    purpose: call.purpose,
    profileVersion: call.version,
    runtime: spec.runtime,
    provider: spec.provider,
    model,
    status: call.status,
    fallbackUsed: call.fallbackUsed,
    locale: call.locale,
    input: redact(call.input),
    output: call.output === undefined ? null : redact(call.output),
    steps: call.steps ? (redact(call.steps) as CallStep[]) : null,
    tokensIn: usage.inputTokens,
    tokensOut: usage.outputTokens,
    costMicroUsd,
    latencyMs: Date.now() - call.started,
    requestId: ctx.requestId,
    personRef: call.personId
      ? createHash('sha256')
          .update(`${ctx.app.env.APE_AUTH_SECRET}:${call.personId}`)
          .digest('hex')
          .slice(0, 32)
      : null,
    refs: call.refs ?? null,
    error: call.error ?? null,
  });
  return callId;
}

/** A check's name is a short code (e.g. `reveal`), never text: it stays after payloads are deleted. */
const CHECK_NAME = /^[a-z][a-z0-9_.]{0,59}$/;

/**
 * Record checks the product ran on a call's answer, such as a check that needs the turn's context:
 * `noteChecks(ctx, callId, { check: 'reveal', passed: false })`. They join the call's row in the
 * order noted, and the call's detail shows them. An unknown call or a name that isn't a code throws.
 */
export async function noteChecks(
  ctx: Ctx,
  callId: string,
  ...checks: readonly CallCheck[]
): Promise<void> {
  if (checks.length === 0) return;
  if (checks.some((c) => !CHECK_NAME.test(c.check)))
    throw new Error('A check is named by a short code, such as "reveal"');
  const noted = checks.map(({ check, passed }) => ({ check, passed }));
  const rows = await ctx.app.orm.em
    .fork()
    .execute<{ id: string }[]>(
      `update ai_calls set checks = coalesce(checks, '[]'::jsonb) || cast(? as jsonb) where id = ? returning id`,
      [JSON.stringify(noted), callId],
    );
  if (rows.length === 0) throw new Error(`No AI call ${callId}`);
}
