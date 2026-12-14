import { afterEach, expect, it, vi } from 'vitest';
import { readPlan } from './commands/ui/plan-files.ts';
import { planningSaveFiles } from './commands/ui/save-files.ts';
import { clearHostSaves, hostSaveFixture } from './test/host-save-fixture.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });
afterEach(clearHostSaves);

const text =
  '# App structure\n| Section | First screen | Who | Place | Main |\n|---|---|---|---|---|\n| Home | / | members | app | yes |\nPhone: tabs; wider: rail.\nWide lists: list beside detail; preserve selection on resize.\n';

it('reads the plan file, offers it in Structure review, commits it and reports clean files', async () => {
  const f = await hostSaveFixture();
  f.put('apps/app/src/app/index.tsx', 'export default function Home() {}');
  f.put('plan/structure.md', text);
  f.put('plan/journeys.md', 'Unrelated journey edit');
  const facts = await readPlan(f.root);
  expect(facts.structure?.rows).toEqual([
    { section: 'Home', screen: '/', who: 'members', place: 'app', main: true },
  ]);
  expect(await planningSaveFiles(f.root)).toContain('plan/structure.md');
  const review = await f.call('/api/save', { step: 'structure' });
  // Every changed planning file starts ticked; this person saves only the structure.
  expect(review.body.preview).toEqual(['plan/journeys.md', 'plan/structure.md']);
  const chosen = await f.call('/api/save', { step: 'structure', files: ['plan/structure.md'] });
  const result = await f.call('/api/save', {
    step: 'structure',
    files: ['plan/structure.md'],
    fingerprint: chosen.body.fingerprint,
  });
  expect(result.body).toMatchObject({ ok: true, files: ['plan/structure.md'] });
  expect(result.body.commit).toMatch(/^[a-f0-9]{40}$/);
  expect(await planningSaveFiles(f.root)).not.toContain('plan/structure.md');
  expect(await planningSaveFiles(f.root)).toContain('plan/journeys.md');
});

it('keeps no-file products readable and names an invalid row without hiding the rest of the plan', async () => {
  const f = await hostSaveFixture();
  expect((await readPlan(f.root)).structure).toBeUndefined();
  f.put('plan/structure.md', text.replace('| Home | / |', '| Archive | |'));
  const facts = await readPlan(f.root);
  expect(facts.structure).toMatchObject({
    rows: [],
    notes: [],
    problem: expect.stringContaining('Archive'),
  });
  expect(facts).toHaveProperty('brief');
  expect(facts).toHaveProperty('journeys');
});
