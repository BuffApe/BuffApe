import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { diagnosticSentenceSchema, safeDiagnosticsSchema } from '@buffcore/contracts/workbench';
import { afterEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { en } from './commands/ui/commands.en.ts';
import { es } from './commands/ui/commands.es.ts';
import { commandT as t } from './commands/ui/commands.ts';
import { releaseApproval } from './commands/ui/release-approval.ts';
import type { Start } from './commands/ui/runner.ts';
import {
  readSnapshotEvidence,
  snapshotFiles,
  writeSnapshotEvidence,
} from './commands/ui/snapshot-evidence.ts';
import { snapshotFailure } from './commands/ui/snapshot-problems.ts';
import { configuredSnapshotRedact } from './commands/ui/snapshot-redaction.ts';
import { child, clearProducts, done, product } from './test/change-environment-fixture.ts';
import { deploy, evidence, prove, studio } from './test/snapshot-evidence-fixture.ts';
import { snapshotEnvironment } from './test/snapshot-runner.ts';

// Each test runs a real snapshot; under a full parallel run one can pass 5 s.
vi.setConfig({ testTimeout: 15_000 });

afterEach(() => {
  vi.unstubAllEnvs();
  clearProducts();
});
const cases = [
  'missing',
  'empty',
  'corrupt',
  'invalid record',
  'stale',
  'failed',
  'unreadable',
  'dead lock',
  'unknown lock',
] as const;

function damage(root: string, kind: (typeof cases)[number]) {
  const files = snapshotFiles(root);
  if (kind === 'missing' || kind === 'unreadable') unlinkSync(files.evidence);
  if (kind === 'unreadable') mkdirSync(files.evidence);
  if (kind === 'empty') writeFileSync(files.evidence, '');
  if (kind === 'corrupt') writeFileSync(files.evidence, '{');
  if (kind === 'invalid record') writeFileSync(files.evidence, '{"result":"passed"}');
  if (kind === 'stale')
    writeFileSync(
      files.evidence,
      `${JSON.stringify({ ...evidence(root), commit: '0'.repeat(40) })}\n`,
    );
  if (kind === 'failed')
    writeFileSync(
      files.evidence,
      `${JSON.stringify({ ...evidence(root, 'failed'), detail: 'checkout-1: text clipped' })}\n`,
    );
  if (kind === 'unknown lock') writeFileSync(files.lock, '{}');
  if (kind === 'dead lock') {
    const ended = spawnSync(process.execPath, ['-e', ''], {
      cwd: root,
      env: snapshotEnvironment(),
      windowsHide: true,
    });
    expect(ended.status).toBe(0);
    writeFileSync(
      files.lock,
      JSON.stringify({ id: 'dead', host: hostname(), process: { pid: ended.pid, started: '0' } }),
    );
  }
}

it.each(cases.flatMap((kind) => (['en', 'es'] as const).map((locale) => ({ kind, locale }))))(
  'approval and release refuse $kind evidence in $locale, then accept only exact passing evidence',
  async ({ kind, locale }) => {
    const { root } = product(true);
    await prove(root);
    expect(releaseApproval(root).status).toBe(201);
    const approvalFile = join(root, '.git/ape-release-approval.json');
    const approval = readFileSync(approvalFile, 'utf8');
    damage(root, kind);
    vi.stubEnv('LC_ALL', locale);
    const process = child();
    const start = vi.fn<Start>(() => process);
    const ui = await studio(root, start);
    try {
      for (const [path, body] of [
        ['/api/approve', { kind: 'release' }],
        ['/api/run', deploy],
      ] as const) {
        const response = await ui.post(path, body);
        expect(response.status).toBe(409);
        const error = String(((await response.json()) as { error: string }).error);
        expect(error).toContain(locale === 'es' ? 'La captura' : 'Snapshot');
        expect(error).not.toContain(root);
        expect(error).toContain(evidence(root).commit);
        if (kind === 'failed') expect(error).not.toContain('checkout-1');
      }
      expect(start).not.toHaveBeenCalled();
      expect(readFileSync(approvalFile, 'utf8')).toBe(approval);
      const files = snapshotFiles(root);
      if (kind === 'unreadable') rmdirSync(files.evidence);
      if (kind.endsWith('lock')) unlinkSync(files.lock);
      await prove(root);
      expect((await ui.post('/api/approve', { kind: 'release' })).status).toBe(200);
      expect((await ui.post('/api/run', deploy)).status).toBe(202);
      expect(start).toHaveBeenCalledOnce();
      done(process, { result: 'unchanged' });
      unlinkSync(files.evidence);
      expect((await ui.post('/api/approve', { kind: 'release' })).status).toBe(409);
      expect((await ui.post('/api/run', deploy)).status).toBe(409);
      expect(start).toHaveBeenCalledOnce();
    } finally {
      await ui.close();
    }
  },
  20_000,
);

it('a committed product without a prototype releases without evidence; deleting a prototype working file cannot exempt one', async () => {
  const absent = product();
  expect(readSnapshotEvidence(absent.root).state).toBe('missing');
  expect(releaseApproval(absent.root).status).toBe(201);
  const process = child();
  const ui = await studio(absent.root, () => process);
  try {
    expect((await ui.post('/api/run', deploy)).status).toBe(202);
    done(process, { result: 'unchanged' });
  } finally {
    await ui.close();
  }
  const present = product(true);
  expect(releaseApproval(present.root).status).toBe(409);
  unlinkSync(join(present.root, 'prototype/scenes.ts'));
  expect(releaseApproval(present.root).status).toBe(409);
});

it('atomic evidence writes preserve commit, result and time and leave no temporary proof to trust', async () => {
  const { root } = product(true);
  const record = evidence(root);
  await writeSnapshotEvidence(root, record);
  expect(readSnapshotEvidence(root)).toEqual({ state: 'record', evidence: record });
  writeFileSync(snapshotFiles(root).evidence, '[]');
  expect(readSnapshotEvidence(root).state).toBe('corrupt');
  expect(releaseApproval(root).status).toBe(409);
});

const legacyDiagnostics = safeDiagnosticsSchema.unwrap().extend({
  sentence: diagnosticSentenceSchema
    .exclude(['ui.snapshot.failed.keptScene', 'prototype.checkoutChanged'])
    .optional(),
});

// Version 0.8.22's reader and JSON-only redactor from c38ae434, with its sentence vocabulary.
const legacyMetadata = z.strictObject({
  version: z.literal(1),
  commit: z.string().regex(/^[a-f0-9]{40,64}$/),
  result: z.enum(['passed', 'failed']),
  at: z
    .string()
    .refine((at) => Number.isFinite(Date.parse(at)) && new Date(at).toISOString() === at),
  detail: z.string().optional(),
  diagnostics: legacyDiagnostics.optional(),
});

function readLegacySnapshotEvidence(root: string) {
  let text: string;
  try {
    text = readFileSync(snapshotFiles(root).evidence, 'utf8');
  } catch (error) {
    return { state: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'unreadable' };
  }
  if (!text.trim()) return { state: 'empty' };
  try {
    const value = legacyMetadata.parse(JSON.parse(text));
    if (text !== `${JSON.stringify(value)}\n`) return { state: 'corrupt' };
    return {
      state: 'record',
      evidence: {
        version: 1,
        commit: value.commit,
        result: value.result,
        at: value.at,
        ...(value.result === 'failed' && value.diagnostics
          ? { diagnostics: legacySavedDiagnostics(root, value.diagnostics) }
          : {}),
      },
    };
  } catch {
    return { state: 'corrupt' };
  }
}

function legacySavedDiagnostics(root: string, stored: z.infer<typeof legacyDiagnostics>) {
  const redact = configuredSnapshotRedact(root);
  const notices = new Set([en['ui.snapshot.finding.hidden'], es['ui.snapshot.finding.hidden']]);
  const preserveStatic = (text: string) =>
    JSON.stringify(JSON.parse(text), (key, entry: unknown) =>
      typeof entry === 'string'
        ? key === 'message' && notices.has(entry)
          ? t('ui.snapshot.finding.hidden')
          : redact(entry)
        : entry,
    );
  return snapshotFailure(root, stored.findings, {
    total: stored.total,
    subjects: stored.subjects,
    sentence: stored.sentence,
    redact: preserveStatic,
  });
}

it.each([
  ['ui.snapshot.failed.keptScene', 'ui.snapshot.failed.problems', ['home']],
  ['prototype.checkoutChanged', 'ui.snapshot.sourceChanged', ['abcdef0', 'abcdef1']],
] as const)(
  'writes version-1 evidence for %s that the 0.8.22 reader accepts',
  async (live, legacy, subjects) => {
    const { root } = product(true);
    const findings =
      live === 'ui.snapshot.failed.keptScene'
        ? [{ path: 'prototype/scenes.ts', line: 1, message: 'Could not load sample data' }]
        : [];
    const diagnostics = safeDiagnosticsSchema.parse({
      findings,
      total: findings.length,
      sentence: live,
      subjects,
    });
    expect(legacyDiagnostics.safeParse(diagnostics).success).toBe(false);
    await writeSnapshotEvidence(root, { ...evidence(root, 'failed'), diagnostics });
    const summary = { findings: [], total: 0, sentence: legacy };
    const expected = {
      state: 'record',
      evidence: { version: 1, result: 'failed', diagnostics: summary },
    };
    expect(readLegacySnapshotEvidence(root)).toMatchObject(expected);
    expect(readSnapshotEvidence(root)).toMatchObject(expected);
    const stored = JSON.parse(readFileSync(snapshotFiles(root).evidence, 'utf8'));
    expect(stored.diagnostics).toEqual(summary);
    expect(diagnostics).toMatchObject({ findings, subjects, sentence: live });
  },
);
