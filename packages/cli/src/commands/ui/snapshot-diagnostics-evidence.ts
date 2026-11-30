import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { rename, unlink, writeFile } from 'node:fs/promises';
import { type SafeDiagnostics, safeDiagnosticsSchema } from '@buffcore/contracts/workbench';
import { z } from 'zod';
import { en } from './commands.en.ts';
import { es } from './commands.es.ts';
import { commandT as t } from './commands.ts';
import { snapshotFiles } from './snapshot-evidence.ts';
import { snapshotFailure } from './snapshot-problems.ts';
import { configuredSnapshotRedact } from './snapshot-redaction.ts';

export interface SnapshotEvidence {
  version: 1;
  commit: string;
  result: 'passed' | 'failed';
  at: string;
  diagnostics?: SafeDiagnostics;
}
export type EvidenceRead =
  | { state: 'missing' | 'empty' | 'corrupt' | 'unreadable' }
  | { state: 'record'; evidence: SnapshotEvidence };
const metadata = z.strictObject({
  version: z.literal(1),
  commit: z.string().regex(/^[a-f0-9]{40,64}$/),
  result: z.enum(['passed', 'failed']),
  at: z
    .string()
    .refine((at) => Number.isFinite(Date.parse(at)) && new Date(at).toISOString() === at),
  detail: z.string().optional(),
  diagnostics: safeDiagnosticsSchema.optional(),
});

/** Only capture reads the legacy diagnostic field; it is discarded immediately. */
export function readSnapshotEvidence(root: string, file?: string): EvidenceRead {
  let text: string;
  try {
    text = readFileSync(file ?? snapshotFiles(root).evidence, 'utf8');
  } catch (error) {
    return { state: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'unreadable' };
  }
  if (!text.trim()) return { state: 'empty' };
  try {
    const value = metadata.parse(JSON.parse(text));
    if (text !== `${JSON.stringify(value)}\n`) return { state: 'corrupt' };
    return {
      state: 'record',
      evidence: {
        version: 1,
        commit: value.commit,
        result: value.result,
        at: value.at,
        ...(value.result === 'failed' && value.diagnostics
          ? { diagnostics: savedDiagnostics(root, value.diagnostics) }
          : {}),
      },
    };
  } catch {
    return { state: 'corrupt' };
  }
}

/** Persisted findings are untrusted input; only the known generated message is static copy. */
function savedDiagnostics(root: string, stored?: SafeDiagnostics): SafeDiagnostics {
  const redact = configuredSnapshotRedact(root);
  const notices = new Set([en['ui.snapshot.finding.hidden'], es['ui.snapshot.finding.hidden']]);
  const preserveStatic = (text: string) => {
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      return redact(text);
    }
    if (!Array.isArray(value)) return redact(text);
    return JSON.stringify(value, (key, entry: unknown) =>
      typeof entry === 'string'
        ? key === 'message' && notices.has(entry)
          ? t('ui.snapshot.finding.hidden')
          : redact(entry)
        : entry,
    );
  };
  return snapshotFailure(root, stored?.findings, {
    total: stored?.total,
    subjects: stored?.subjects,
    sentence: stored?.sentence,
    redact: preserveStatic,
  });
}

/** Older readers accept the summary but cannot read the live finding paths for these sentences. */
function evidenceDiagnostics(diagnostics: SafeDiagnostics) {
  if (diagnostics.sentence === 'ui.snapshot.failed.keptScene')
    return { findings: [], total: 0, sentence: 'ui.snapshot.failed.problems' };
  if (diagnostics.sentence === 'prototype.checkoutChanged')
    return { findings: [], total: 0, sentence: 'ui.snapshot.sourceChanged' };
  return diagnostics;
}

export async function writeSnapshotEvidence(
  root: string,
  evidence: Omit<SnapshotEvidence, 'version'>,
): Promise<void> {
  const file = snapshotFiles(root).evidence;
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(
      temporary,
      `${JSON.stringify({
        version: 1,
        commit: evidence.commit,
        result: evidence.result,
        at: evidence.at,
        ...(evidence.diagnostics ? { diagnostics: evidenceDiagnostics(evidence.diagnostics) } : {}),
      })}\n`,
    );
    await rename(temporary, file);
  } catch {
    throw new Error(t('ui.snapshot.failed.empty'));
  } finally {
    await unlink(temporary).catch(() => {});
  }
}
