// The gate's model steps: `notes.title` chooses the cheapest of three candidates and hands over
// when one fails; a candidate its class doesn't clear can't be published; `notes.title` is
// switched to another provider after a replay comparison, and rolled back; AI › Usage and costs
// shows the spend by purpose, provider and model.
import { HAND_OVER } from '../../apps/playground/src/fixtures.ts';
import { check, type Result, result } from './result.ts';
import { ACTORS, type Stack, until } from './stack.ts';

const HAIKU = 'claude-haiku-5-5';
const MINI = { provider: 'openai', model: 'gpt-5-mini-2025-08-07' };
const PROFILES = '/v1/admin/ai/profiles';

type Call = { id: string; provider: string; model: string; status: string; profileVersion: number };

/** A member writes a note; answers its title and the `notes.title` calls of that request. */
async function writeNote(s: Stack, body: string) {
  const note = await s.api('POST', '/v1/notes', { body }, 'member');
  const list = await s.api('GET', '/v1/admin/ai/calls?purpose=notes.title&limit=1');
  const latest = list.json.items[0] as Call;
  const detail = await s.api('GET', `/v1/admin/ai/calls/${latest.id}`);
  const calls = [detail.json.call, ...detail.json.sameRequest] as Call[];
  calls.sort((a, b) => (a.id < b.id ? -1 : 1));
  return { title: note.json?.title as string, calls };
}

const shown = (calls: Call[]) => calls.map((c) => `${c.provider}/${c.model} ${c.status}`);

/** `notes.title` chooses the cheapest of its three candidates, and hands over when it fails. */
export async function cheapestAndHandOver(s: Stack): Promise<Result> {
  const r = result();
  const { json } = await s.api('GET', PROFILES);
  const title = json.items.find((p: { purpose: string }) => p.purpose === 'notes.title');
  r.measured.profile = { choose: title.published.choose, candidates: title.published.candidates };
  check(r, title.published.candidates.length === 3, 'notes.title lists three candidates');
  const cheap = await writeNote(s, 'Water the basil and the mint.');
  r.measured.cheapest = shown(cheap.calls);
  check(r, cheap.title === 'A first note', 'the note gets its title');
  check(r, cheap.calls.length === 1 && cheap.calls[0]?.model === HAIKU, 'the cheapest answers');
  const over = await writeNote(s, HAND_OVER);
  r.measured.handOver = shown(over.calls);
  check(r, over.title === 'A first note', 'the note still gets its title');
  check(
    r,
    over.calls[0]?.model === HAIKU && over.calls[0]?.status === 'error',
    'the cheapest fails first',
  );
  check(
    r,
    over.calls[1]?.model === MINI.model && over.calls[1]?.status === 'ok',
    'the next answers',
  );
  return r;
}

/** A draft whose candidate the class doesn't clear can't be published. */
export async function unclearedRefused(s: Stack): Promise<Result> {
  const r = result();
  const draft = await s.api('PUT', `${PROFILES}/content.qa/draft`, {
    runtime: 'direct',
    candidates: [{ provider: 'openai', model: 'gpt-6-luna' }],
    choose: 'listed',
    instructions: 'v1',
    limits: { maxOutputTokens: 2000, timeoutMs: 60_000, maxSteps: 4 },
  });
  check(r, draft.status === 200, `the draft saves (${draft.status})`);
  const published = await s.api('POST', `${PROFILES}/content.qa/publish`);
  r.measured.refused = { status: published.status, ...published.json };
  check(r, published.json?.code === 'profile_refused', 'publishing it is refused');
  const problems = (published.json?.details?.problems ?? []) as string[];
  check(
    r,
    problems.some((p) => p.includes('not cleared')),
    'because the class does not clear it',
  );
  await s.api('DELETE', `${PROFILES}/content.qa/draft`);
  return r;
}

/** Switches `notes.title` to OpenAI after a replay comparison, publishes it, and rolls it back. */
export async function switchAndRollBack(s: Stack): Promise<Result> {
  const r = result();
  const url = `${PROFILES}/notes.title`;
  const { json } = await s.api('GET', PROFILES);
  const now = json.items.find((p: { purpose: string }) => p.purpose === 'notes.title').published;
  const { runtime, candidates, instructions, limits } = now;
  const others = candidates.filter((c: { model: string }) => c.model !== MINI.model);
  const draft = { runtime, instructions, limits, choose: 'listed', candidates: [MINI, ...others] };
  check(r, (await s.api('PUT', `${url}/draft`, draft)).status === 200, 'the draft saves');
  const early = await s.api('POST', `${url}/publish`);
  check(r, early.json?.code === 'replay_needed', 'publishing first needs a comparison');
  const started = await s.api('POST', `${url}/draft/replay`);
  check(r, started.status === 200, `the comparison starts (${started.status})`);
  const c = await until(
    async () => (await s.api('GET', `${url}/draft/replay`)).json,
    (v) => v?.status && v.status !== 'running',
  );
  r.measured.comparison = {
    status: c.status,
    source: c.source,
    cases: c.cases?.length,
    published: c.published && { passed: c.published.passed, fromLog: c.published.fromLog },
    draft: c.draft && { passed: c.draft.passed, provider: c.cases?.[0]?.draft?.provider },
  };
  check(r, c.status === 'done' && c.cases.length > 0, 'the comparison runs on the worker');
  check(
    r,
    c.cases.every((k: { draft: { provider: string } }) => k.draft.provider === 'openai'),
    'the draft side ran on OpenAI',
  );
  const published = await s.api('POST', `${url}/publish`);
  check(r, published.status === 200, `the draft is published (${published.status})`);
  const switched = await writeNote(s, 'Book the car in for its service.');
  r.measured.switched = shown(switched.calls);
  check(r, switched.calls.at(-1)?.provider === 'openai', 'new titles come from OpenAI');
  const back = await s.api('POST', `${url}/roll-back`, { version: 1 });
  check(r, back.status === 200, `rolled back (${back.status})`);
  const after = await writeNote(s, 'Return the library books.');
  r.measured.rolledBack = shown(after.calls);
  check(r, after.calls.at(-1)?.model === HAIKU, 'titles come from the cheapest again');
  const audited = await s.sql<{ action: string; actor_id: string }>(
    `select action, actor_id from audit_log where object_id = 'notes.title' and result = 'ok'
     and (action like '%publish' or action like '%roll-back')`,
  );
  check(
    r,
    audited.length === 2 && audited.every((a) => a.actor_id === ACTORS.owner.id),
    'the audit names who published and rolled back',
  );
  return r;
}

/** AI › Usage and costs: the spend by purpose, provider and model. */
export async function usage(s: Stack): Promise<Result> {
  const r = result();
  const { status, json: u } = await s.api('GET', '/v1/admin/ai/usage?days=7');
  check(r, status === 200, `usage answers (${status})`);
  const purposes = u.byPurpose.map((p: { purpose: string }) => p.purpose) as string[];
  const providers = u.byProvider.map((p: { provider: string }) => p.provider) as string[];
  const models = u.byModel.map((m: { model: string }) => m.model) as string[];
  r.measured.today = u.today;
  r.measured.byPurpose = u.byPurpose.map((p: Record<string, unknown>) => [
    p.purpose,
    p.calls,
    p.costMicroUsd,
  ]);
  r.measured.byProvider = providers;
  r.measured.byModel = models;
  for (const p of ['notes.title', 'content.generate.tip', 'content.qa', 'i18n.translate']) {
    check(r, purposes.includes(p), `spend for ${p}`);
  }
  check(r, providers.includes('anthropic') && providers.includes('openai'), 'by provider');
  check(r, models.includes(HAIKU) && models.includes(MINI.model), 'by model');
  check(r, u.today.costMicroUsd > 0, 'today has a cost');
  return r;
}
