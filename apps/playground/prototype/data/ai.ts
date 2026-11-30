/**
 * Synthetic AI calls for the AI › Calls scenes: the playground's `notes.title` (a title for a new
 * note) and a made-up `notes.ask` (questions about your notes, with a tool that searches them).
 * Made up. One `notes.ask` request timed out before its first token, and the next candidate
 * answered in another call; a title stream was interrupted; one session's latest title came
 * after `notes.title` was switched off.
 */
import type { AiCallRow } from '@buffcore/contracts/ai';
import type { z } from 'zod';

type Row = z.infer<typeof AiCallRow> & { streamed: boolean };

const id = (n: number) => `01928c6e-6000-7000-8000-${String(n).padStart(12, '0')}`;
const request = (n: number) => `01928c6e-7000-7000-8000-${String(n).padStart(12, '0')}`;

/** The session `notes.title` was answering in when it was switched off, and another one. */
export const SESSION = '01928c6e-5000-7000-8000-000000000001';
const OTHER_SESSION = '01928c6e-5000-7000-8000-000000000002';

const haiku = { runtime: 'direct', provider: 'anthropic', model: 'claude-haiku-5-5' };
const flash = { runtime: 'direct', provider: 'google-vertex', model: 'gemini-2.5-flash' };

const row = (n: number, fields: Partial<Row> & Pick<Row, 'at' | 'purpose' | 'status'>): Row => ({
  id: id(n),
  profileVersion: 2,
  ...haiku,
  fallbackUsed: false,
  locale: 'en',
  tokensIn: 0,
  tokensOut: 0,
  costMicroUsd: 0,
  latencyMs: 0,
  requestId: request(n),
  streamed: false,
  ...fields,
});

const interrupted = row(1, {
  at: '2026-10-12T13:58:10.000Z',
  purpose: 'notes.title',
  status: 'aborted',
  streamed: true,
  tokensIn: 38,
  tokensOut: 3,
  costMicroUsd: 53,
  latencyMs: 410,
});

/** The fallback profile's answer, and the attempt that timed out before it: one request. */
const answered = row(2, {
  at: '2026-10-12T13:52:04.500Z',
  purpose: 'notes.ask',
  status: 'ok',
  streamed: true,
  ...flash,
  tokensIn: 1212,
  tokensOut: 64,
  costMicroUsd: 524,
  latencyMs: 1940,
  requestId: request(2),
});
const timedOut = row(3, {
  at: '2026-10-12T13:52:02.000Z',
  purpose: 'notes.ask',
  status: 'timeout',
  fallbackUsed: true,
  streamed: true,
  tokensIn: 1180,
  costMicroUsd: 1180,
  latencyMs: 1500,
  requestId: request(2),
});

/** Every call, newest first: what AI › Calls shows with no filter. */
export const calls: Row[] = [
  interrupted,
  answered,
  timedOut,
  row(4, {
    at: '2026-10-12T13:47:00.000Z',
    purpose: 'notes.title',
    status: 'ok',
    tokensIn: 42,
    tokensOut: 4,
    costMicroUsd: 62,
    latencyMs: 580,
  }),
  row(5, {
    at: '2026-10-12T13:41:00.000Z',
    purpose: 'notes.ask',
    status: 'ok',
    streamed: true,
    tokensIn: 1240,
    tokensOut: 86,
    costMicroUsd: 1670,
    latencyMs: 1820,
  }),
  row(6, {
    at: '2026-10-12T13:30:00.000Z',
    purpose: 'notes.title',
    status: 'check_failed',
    fallbackUsed: true,
    tokensIn: 44,
    tokensOut: 31,
    costMicroUsd: 199,
    latencyMs: 910,
  }),
  row(7, {
    at: '2026-10-12T13:12:00.000Z',
    purpose: 'notes.title',
    status: 'ok',
    tokensIn: 40,
    tokensOut: 5,
    costMicroUsd: 65,
    latencyMs: 520,
  }),
];

/** Totals over every call (the list shows only the newest). */
export const totals = {
  calls: 1284,
  costMicroUsd: 1_936_400,
  tokensIn: 1_104_600,
  tokensOut: 61_250,
  p50Ms: 690,
  p95Ms: 2310,
};

/** The latest title in the session, after notes.title was switched off. */
const killed = row(11, {
  at: '2026-10-12T14:06:30.000Z',
  purpose: 'notes.title',
  profileVersion: 3,
  status: 'killed',
  fallbackUsed: true,
  latencyMs: 3,
});

/** One session's calls, filtered by its ID. */
export const sessionCalls: Row[] = [
  killed,
  row(12, {
    at: '2026-10-12T14:03:00.000Z',
    purpose: 'notes.ask',
    status: 'ok',
    streamed: true,
    tokensIn: 1240,
    tokensOut: 86,
    costMicroUsd: 1670,
    latencyMs: 1820,
  }),
  row(13, {
    at: '2026-10-12T14:01:00.000Z',
    purpose: 'notes.title',
    profileVersion: 3,
    status: 'ok',
    streamed: true,
    tokensIn: 46,
    tokensOut: 5,
    costMicroUsd: 71,
    latencyMs: 640,
  }),
  interrupted,
];

export const sessionTotals = {
  calls: 4,
  costMicroUsd: 1794,
  tokensIn: 1324,
  tokensOut: 94,
  p50Ms: 525,
  p95Ms: 1644,
};

const answer = 'You picked up the bike from the repair shop on 28 September.';

/**
 * The fallback model's answer in full: a search of the member's notes, then the answer, and the
 * checks the product ran on it (one failed).
 */
export const answeredDetail = {
  ...answered,
  class: 'personal',
  input: { question: 'When did I pick up the bike from the repair shop?' },
  steps: [
    {
      text: '',
      toolCalls: [
        {
          tool: 'search_notes',
          input: { query: 'bike repair shop', limit: 3 },
          output: [{ title: 'Pick up the bike from the repair shop', at: '2026-09-28' }],
        },
      ],
    },
    { text: answer, toolCalls: [] },
  ],
  output: answer,
  refs: { sessionId: OTHER_SESSION },
  error: null,
  checks: [
    { check: 'cites_a_date', passed: true },
    { check: 'names_the_note', passed: false },
  ],
};

/** The switched-off title in full: it never reached AI, and the purpose's fallback answered. */
export const killedDetail = {
  ...killed,
  class: 'authoring',
  input: { body: 'Pack the tent, two sleeping bags and the camping stove for Saturday.' },
  steps: null,
  output: null,
  refs: { sessionId: SESSION },
  error: null,
  checks: [],
};

/** The other call of the answered request: the attempt that timed out. */
export const answeredRequest = [timedOut];
