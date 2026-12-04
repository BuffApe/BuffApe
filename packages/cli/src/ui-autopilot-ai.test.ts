// Autopilot's AI approval end to end (S4), with the real gate (no aiApprove mock): the loop's
// snapshot, the studio's own fresh critique turn for that report, then the approver. Fake turns only.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as versions from './commands/prototype/versions.ts';
import { clearProducts, commit, fixtureEngine, product, put } from './test/autopilot-fixture.ts';
import { freshSnapshot, snapshotStudio } from './test/autopilot-snapshot.ts';

const turns = vi.hoisted(() => ({ critique: 'clean' as 'clean' | 'none' }));
vi.mock('./commands/prototype/approver.ts', async (load) => ({
  ...(await load<object>()),
  cliCritic: (root: string) => async (folder: string) => {
    if (turns.critique === 'none') return { state: 'ci', agent: 'claude' };
    const { commit } = JSON.parse(readFileSync(join(root, folder, 'report.json'), 'utf8'));
    return { state: 'done', text: `# Critique · notes · ${commit}\n\n## Fix\n- **P1** spacing\n` };
  },
  cliApprover: () => async () => ({
    state: 'done',
    decision: 'approve',
    reason: 'Every check passed.',
    agent: 'claude',
    model: 'sonnet-5.5',
    session: 'fresh-approver',
  }),
}));

/** The fixture's snapshot, with a full run's selector record (it agrees by drawing every look). */
function selectedSnapshot(root: string, validationCommit?: string) {
  const result = freshSnapshot(root, validationCommit);
  const file = join(root, result.json.folder, 'report.json');
  const report = JSON.parse(readFileSync(file, 'utf8'));
  const selector = { skipped: 'full', turns: [], picks: [], dropped: [], floor: [] };
  put(root, `${result.json.folder}/report.json`, JSON.stringify({ ...report, selector }));
  return result;
}

const engines: ReturnType<typeof fixtureEngine>[] = [];
const studios: ReturnType<typeof snapshotStudio>[] = [];
beforeEach(() => {
  vi.stubEnv('LC_ALL', 'en');
  turns.critique = 'clean';
});
afterEach(async () => {
  for (const f of engines.splice(0)) await f.engine.shutdown();
  for (const studio of studios.splice(0)) studio.close();
  vi.unstubAllEnvs();
});
afterAll(clearProducts);

function open() {
  const root = product();
  const f = fixtureEngine(root);
  const studio = snapshotStudio(root, selectedSnapshot);
  engines.push(f);
  studios.push(studio);
  put(
    root,
    'plan/changes/C-001-notes.md',
    '---\nid: C-001\ntitle: Notes\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen: [pnpm test]\n---\nNotes.\n',
  );
  commit(root);
  return { ...f, root };
}

it('approves by AI when every condition holds, recording the approver and its reason', async () => {
  const f = open();
  await f.turn({ work: 'design', page: 'prototype' }, () => {});
  const signature = versions.readVersions(f.root, 'C-001').approved?.approval.signatures[0];
  expect(signature).toMatchObject({
    agent: 'claude',
    ai: { model: 'sonnet-5.5', reason: 'Every check passed.' },
  });
}, 60_000);

it('waits for a person when the building agent wrote design/critique.md and no critique turn ran', async () => {
  const f = open();
  turns.critique = 'none';
  // A clean critique the building agent wrote and committed: never read.
  put(f.root, 'design/critique.md', '# Critique · notes · 0000000\n\nNo problems.\n');
  commit(f.root);
  const chat = await f.turn({ work: 'design', page: 'prototype' }, () => {});
  expect(chat?.messages.map((message) => message.text).join()).toContain(
    'critique turn for this report did not finish (tests or CI)',
  );
  expect(versions.readVersions(f.root, 'C-001').approved).toBeUndefined();
}, 60_000);
