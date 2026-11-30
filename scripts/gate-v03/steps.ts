// v0.3's exit gate (docs/ROADMAP.md) in the playground: each step returns what it measured and the
// checks that failed. `run.ts` starts the playground and runs them in order.

import type { Browser } from 'playwright-core';
import { AiCall } from '../../packages/modules/src/ai/index.ts';
import { setSwitch } from '../../packages/modules/src/ops/index.ts';
import { readLog } from '../../packages/modules/src/realtime/index.ts';
import { type Notes, openNotes } from './notes-page.ts';
import { type Stack, URLS } from './stack.ts';

const NOTE = 'Buy rice, black beans and limes for the party on Sunday.';
const TITLE = 'A first note';
const OWNER = JSON.stringify({
  kind: 'operator',
  id: '01928c6e-0000-7000-8000-000000000001',
  roles: ['owner'],
});

export type Result = { measured: Record<string, unknown>; failed: string[] };
const result = (): Result => ({ measured: {}, failed: [] });
const check = (r: Result, ok: boolean, what: string) => {
  if (!ok) r.failed.push(what);
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Type a note, press "Suggest a title" and wait for the title's `title.done`. */
async function suggest(notes: Notes, note: string) {
  const done = () => Promise.resolve(notes.live.filter((f) => f.t === 'title.done').length);
  const before = await done();
  const started = Date.now();
  await notes.type(note);
  await notes.press();
  const arrived = await notes.until(done, (n) => n > before, 30_000);
  const pieces = notes.live.filter((f) => f.t === 'title.piece').length;
  const shown = await notes.until(notes.title, (t) => t.length > 0, 5_000);
  return { arrived: arrived.ok, pieces, title: shown.value, ms: Date.now() - started };
}

/** 1. The typed note's title streams back over the live session; 2. then `notes.title` off. */
export async function streamed(browser: Browser, stack: Stack) {
  const r = result();
  const context = await browser.newContext();
  let sessionId: string | undefined;
  try {
    const notes = await openNotes(context, URLS.app);
    const said = await suggest(notes, NOTE);
    r.measured.suggested = said;
    check(r, said.arrived, 'the title arrives over the live session');
    check(r, said.pieces > 0, 'the title streams in pieces');
    check(r, said.title === TITLE, 'the title shown');
    sessionId = notes.live.find((f) => f.sid)?.sid;
    r.measured.sessionId = sessionId;
    const off = await switchedOff(notes, stack);
    r.measured.switchedOff = off.measured;
    r.failed.push(...off.failed);
  } finally {
    await context.close();
  }
  return { ...r, sessionId };
}

/** 2. `notes.title` switched off: the plain title comes back, and the page says so. */
async function switchedOff(notes: Notes, stack: Stack): Promise<Result> {
  const r = result();
  const ctx = stack.t.app.ctx();
  await setSwitch(ctx, 'notes.title', true);
  try {
    const said = await suggest(notes, 'Pick up the bike from the repair shop');
    const shows = await notes.shows();
    r.measured.purposeOff = { ...said, notice: shows.includes('AI is off right now') };
    check(r, said.title === 'Note', 'notes.title off: the fallback title');
    check(
      r,
      shows.includes('AI is off right now, so this is a plain title.'),
      'notes.title off: said so',
    );
  } finally {
    await setSwitch(ctx, 'notes.title', false);
  }
  return r;
}

/** 3. The streamed call in AI › Calls, under its session, with its steps and cost. */
export async function inAiCalls(
  browser: Browser,
  stack: Stack,
  sessionId: string,
): Promise<Result> {
  const r = result();
  const [call] = await stack.t.app.orm.em
    .fork()
    .find(
      AiCall,
      { purpose: 'notes.title', status: 'ok', refs: { session: sessionId } },
      { limit: 1 },
    );
  r.measured.row = call && { id: call.id, steps: call.steps, costMicroUsd: call.costMicroUsd };
  check(r, Boolean(call?.steps?.[0]?.toolCalls.length), 'the row has the tool step');
  const context = await browser.newContext();
  try {
    await context.route(`${URLS.api}/**`, (route) =>
      route.continue({ headers: { ...route.request().headers(), 'x-gate-actor': OWNER } }),
    );
    const page = await context.newPage();
    await page.goto(`${URLS.admin}/ai/calls?ref=${sessionId}`);
    await page.getByText('notes.title').first().waitFor({ timeout: 60_000 });
    const list = await page.locator('body').innerText();
    await page.goto(`${URLS.admin}/ai/calls?ref=${sessionId}&call=${call?.id}`);
    await page.getByText('recent_titles').first().waitFor({ timeout: 60_000 });
    const detail = await page.locator('body').innerText();
    r.measured.list = list.slice(0, 600);
    r.measured.detail = detail.slice(0, 1200);
    check(r, list.includes('notes.title'), 'listed under the session');
    check(
      r,
      detail.includes('recent_titles') && detail.includes(TITLE),
      'the detail shows the tool step and the text',
    );
    check(r, /\$\s?0\.\d+/.test(detail), 'the detail shows the cost');
  } finally {
    await context.close();
  }
  return r;
}

/** 4. A dropped socket: what the server sent meanwhile is resent once, nothing doubled. */
export async function dropped(browser: Browser, stack: Stack): Promise<Result> {
  const r = result();
  const context = await browser.newContext();
  try {
    const notes = await openNotes(context, URLS.app);
    const first = await suggest(notes, 'Call the dentist about Thursday');
    check(r, first.title === TITLE, 'the first title');
    const sid = notes.live.find((f) => f.sid)?.sid as string;
    const log = async () =>
      (await readLog(stack.t.app.ctx(), sid)).map(
        (e) => e.message as { t: string; id: string; seq: number },
      );
    const dones = async () => (await log()).filter((m) => m.t === 'title.done').length;
    stack.relay.pause();
    await notes.type('Book club on the 20th');
    await notes.press();
    const both = await notes.until(dones, (n) => n === 2, 20_000);
    check(r, both.ok, 'the second title logged while its frames were lost');
    const received = notes.live.length;
    stack.relay.down();
    const reconnecting = await notes.until(notes.shows, (s) => s.includes('Reconnecting'), 30_000);
    check(r, reconnecting.ok, 'the page says it is reconnecting');
    await sleep(1500);
    stack.relay.up();
    const back = await notes.until(
      async () => notes.live.filter((f) => f.t === 'title.done').length,
      (n) => n === 2,
      60_000,
    );
    check(r, back.ok, 'the missed title arrives after the reconnect');
    r.measured.resent = notes.live.slice(received).map((f) => `${f.seq} ${f.t}`);
    const logged = await log();
    const server = notes.live.filter((f) => f.t !== 'beat' && f.t !== 'welcome');
    const ids = server.map((f) => f.id);
    r.measured.log = logged.map((m) => `${m.seq} ${m.t}`);
    check(r, new Set(ids).size === ids.length, 'no message received twice');
    const expected = logged
      .filter((m) => m.t === 'title.piece' || m.t === 'title.done')
      .map((m) => m.id);
    check(
      r,
      expected.every((id) => ids.includes(id)),
      'every server message received',
    );
    check(r, logged.filter((m) => m.t === 'title.ask').length === 2, 'each ask logged once');
    check(r, (await notes.title()) === TITLE, 'the title shown once, whole');
  } finally {
    stack.relay.up();
    await context.close();
  }
  return r;
}
