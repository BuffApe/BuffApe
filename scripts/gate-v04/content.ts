// The gate's content steps: a tip run on the worker (checks and AI QA, one regenerated, one
// flagged), its QA calls in AI › Calls, the QA report, one tip sent back, approve and publish,
// provenance, and the Spanish translation reaching review. Each answers what it measured.
import { TIPS } from '../../apps/playground/src/fixtures.ts';
import { check, type Result, result } from './result.ts';
import { ACTORS, type Stack, until } from './stack.ts';

type Item = { key: string; itemId: string; versionId: string; result: string; qa: Qa | null };
type Qa = { passed: boolean; attempts: number; reasons: { check: string | null }[] };
export type Run = {
  id: string;
  setId: string;
  displayId: string;
  costMicroUsd: number;
  items: Item[];
};

const byKey = (run: Run, key: string) => run.items.find((i) => i.key === key);

/** Waits for a run to end on the worker; answers it. */
async function ended(s: Stack, id: string): Promise<Run & { status: string; error: string }> {
  return until(
    async () => (await s.api('GET', `/v1/admin/generation/runs/${id}`)).json,
    (run) => !['queued', 'running'].includes(run.status),
  );
}

const setState = async (s: Stack, setId: string) =>
  (await s.api('GET', `/v1/admin/content/sets/${setId}`)).json.state as string;

/** A run on the worker generates a set of tips; checks and AI QA; one regenerated, one flagged. */
export async function generate(s: Stack): Promise<Result & { run?: Run }> {
  const r = result();
  const input = { topic: 'Finding notes again', count: 3 };
  const estimate = await s.api('GET', '/v1/admin/generation/estimate?kind=tip');
  r.measured.estimateBefore = estimate.json.estimate;
  const started = await s.api('POST', '/v1/admin/generation/runs', {
    kind: 'tip',
    title: 'Tips · finding notes',
    input,
  });
  check(r, started.status === 200, `the run starts (${started.status})`);
  if (started.status !== 200) return r;
  check(r, started.json.status === 'queued', 'it waits for the worker');
  const run = await ended(s, started.json.id);
  r.measured.run = { displayId: run.displayId, status: run.status, cost: run.costMicroUsd };
  r.measured.items = run.items.map((i) => [i.key, i.result, i.qa?.attempts]);
  check(r, run.status === 'done', `the run is done (${run.status}: ${run.error})`);
  check(r, byKey(run, 'search')?.result === 'passed', 'search passes its first try');
  const pin = byKey(run, 'pin');
  check(r, pin?.result === 'regenerated', 'pin is regenerated');
  check(r, pin?.qa?.reasons[0]?.check === 'length', 'pin failed its length check first');
  check(r, byKey(run, 'offline')?.result === 'flagged', 'offline is flagged');
  check(r, byKey(run, 'offline')?.qa?.attempts === 3, 'offline had three tries');
  check(r, (await setState(s, run.setId)) === 'in_review', 'the set is in review');
  return { ...r, run };
}

/** The QA agent's runs in AI › Calls, with their steps and cost. */
export async function qaCalls(s: Stack, run: Run): Promise<Result> {
  const r = result();
  const list = await s.api('GET', `/v1/admin/ai/calls?purpose=content.qa&ref=${run.id}`);
  const calls = list.json.items as { id: string; costMicroUsd: number; streamed: boolean }[];
  const totals = await s.api('GET', `/v1/admin/ai/calls/totals?purpose=content.qa&ref=${run.id}`);
  r.measured.qaCalls = calls.length;
  r.measured.qaCost = totals.json.costMicroUsd;
  check(r, calls.length === 5, `five QA calls: search 1, pin 1, offline 3 (${calls.length})`);
  check(
    r,
    calls.every((c) => c.costMicroUsd > 0 && c.streamed),
    'each has a cost and steps',
  );
  const search = byKey(run, 'search');
  const detail = await Promise.all(
    calls.map(async (c) => (await s.api('GET', `/v1/admin/ai/calls/${c.id}`)).json.call),
  );
  const onSearch = detail.find((c) => c.refs.item === search?.itemId);
  const tools = onSearch?.steps?.flatMap((step: { toolCalls: { tool: string }[] }) =>
    step.toolCalls.map((t) => t.tool),
  );
  r.measured.searchSteps = { steps: onSearch?.steps?.length, tools };
  check(r, tools?.includes('read_live') === true, 'QA on search read what is live, as a step');
  return r;
}

/** A person opens the QA report: the run, what it cost, each tip's result. */
export async function qaReport(s: Stack, run: Run): Promise<Result> {
  const r = result();
  const { json } = await s.api('GET', `/v1/admin/generation/sets/${run.setId}/qa-report`);
  const report = json.report;
  r.measured.report = {
    run: report?.run.displayId,
    cost: report?.costMicroUsd,
    items: report?.items.map((i: Item) => [i.key, i.result]),
  };
  check(r, report?.run.id === run.id, 'the report names the run');
  check(r, report?.costMicroUsd > 0, 'the report says what it cost');
  check(r, report?.items.length === 3, 'the report lists the three tips');
  return r;
}

/** Sends the flagged tip back with a note: it regenerates through checks and QA; back in review. */
export async function sendBack(s: Stack, run: Run): Promise<Result> {
  const r = result();
  const offline = byKey(run, 'offline');
  const sent = await s.api(
    'POST',
    `/v1/admin/generation/versions/${offline?.versionId}/send-back`,
    {
      note: TIPS.note,
    },
  );
  check(r, sent.status === 200, `sent back (${sent.status})`);
  if (sent.status !== 200) return r;
  check(r, (await setState(s, run.setId)) === 'qa', 'the set waits while it regenerates');
  const redo = await ended(s, sent.json.id);
  const item = redo.items[0];
  r.measured.redo = { status: redo.status, result: item?.result, cost: redo.costMicroUsd };
  check(r, item?.result === 'passed', 'it passes QA with the note');
  check(r, (await setState(s, run.setId)) === 'in_review', 'the set is back in review');
  const version = await s.api(
    'GET',
    `/v1/admin/content/items/${offline?.itemId}/versions/${offline?.versionId}`,
  );
  check(r, version.json.content?.text === TIPS.fixed, 'the tip says what the note asked');
  return r;
}

/** Approves the set with its tips and publishes it; provenance opens from a published tip. */
export async function publishAndProvenance(s: Stack, run: Run): Promise<Result> {
  const r = result();
  const published = await s.api('POST', `/v1/admin/content/sets/${run.setId}/publish`);
  check(r, published.json?.state === 'published', `the set is published (${published.status})`);
  const read = await s.api('GET', '/v1/content/tip/pin', undefined, 'member');
  check(r, read.json?.content?.text === TIPS.short, 'members read the published tip');
  const pin = byKey(run, 'pin');
  const { json: p } = await s.api('GET', `/v1/admin/generation/provenance/${pin?.versionId}`);
  r.measured.provenance = {
    run: p.run?.displayId,
    qa: p.qa && { passed: p.qa.passed, attempts: p.qa.attempts },
    calls: p.calls?.map((c: Record<string, unknown>) => [c.purpose, c.profileVersion, c.model]),
    approvedBy: p.approvedBy,
  };
  check(r, p.state === 'published' && p.run?.id === run.id, 'provenance names the run');
  check(r, p.qa?.attempts === 2, 'provenance shows its QA result');
  check(r, p.approvedBy === ACTORS.owner.id, 'and who approved');
  check(r, p.calls?.length >= 2, 'and the profile versions its calls ran on');
  return r;
}

/** The published set is translated into Spanish through the same flow, and reaches review. */
export async function translate(s: Stack, run: Run): Promise<Result> {
  const r = result();
  const started = await s.api('POST', `/v1/admin/generation/sets/${run.setId}/translate`, {
    locale: 'es',
    title: 'Consejos · encontrar notas',
  });
  check(r, started.status === 200, `the translation starts (${started.status})`);
  if (started.status !== 200) return r;
  const es = await ended(s, started.json.id);
  r.measured.items = es.items.map((i) => [i.key, i.result, i.qa?.reasons[0]?.check ?? null]);
  check(r, es.status === 'done', `the translation run is done (${es.status})`);
  const search = byKey(es, 'search');
  check(r, search?.result === 'regenerated', 'search is translated again');
  check(r, search?.qa?.reasons[0]?.check === 'glossary', 'after missing the glossary term');
  const set = (await s.api('GET', `/v1/admin/content/sets/${es.setId}`)).json;
  r.measured.set = { displayId: set.displayId, locale: set.locale, state: set.state };
  check(r, set.locale === 'es' && set.state === 'in_review', 'the Spanish set is in review');
  return r;
}
