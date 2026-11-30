/**
 * Capture pipeline (tests walk these rows in order; transport JSON escaping is decoded first):
 * | Stage | Operation |
 * | a | Strip ANSI, controls, default-ignorables, format characters, selectors and fillers; CRLF/CR/LF become LF. |
 * | b | NFKC then percent-decode up to three times; refuse remaining encodings. |
 * | c | Redact the whole normalized text with merged overlapping/adjacent/wrapped spans, including path-separator spellings. |
 * | d | Parse findings; transport keys and coordinates are protocol, not diagnostic words. |
 * | e | Resolve product-relative paths or drop them, then normalize and redact the resolved path again. |
 * | f | Allow canonical message tokens; a stack starts with at and contains a :digit token. |
 * | g | Count before capping at 20; the display generates and N more. Static words stay readable. |
 */
import type { DiagnosticSentence, SafeDiagnostics } from '@buffcore/contracts/workbench';
import { safeDiagnosticsSchema, snapshotAccessSentenceSchema } from '@buffcore/contracts/workbench';
import { type CommandSpec, jsonOf, commandT as t } from './commands.ts';
import { location, productPath } from './snapshot-location.ts';
import { normalizeSnapshotText } from './snapshot-normalize.ts';
import { configuredSnapshotRedact, type SnapshotRedact } from './snapshot-redaction.ts';
import { allowedMessage } from './snapshot-tokens.ts';

export const SNAPSHOT_PROBLEM_LIMIT = 20;
export const snapshotRun = (id: string, spec?: CommandSpec) =>
  ['snapshot', 'post-merge', 'snapshot-check', 'compare', 'change'].includes(
    id.split(':')[0] ?? '',
  ) ||
  !!spec?.validationCommit ||
  (spec?.program === 'ape' &&
    ((spec.args[0] === 'prototype' && ['snapshot', 'compare'].includes(spec.args[1] ?? '')) ||
      (spec.args[0] === 'change' && spec.args.includes('--check'))));

type Options = Pick<SafeDiagnostics, 'sentence' | 'version'> & {
  compare?: boolean;
  redact?: SnapshotRedact;
  reason?: 'timeout' | 'output' | 'servers';
  total?: number;
  subjects?: readonly string[];
  keptProblems?: ReadonlySet<number> | undefined;
};

function compareSentence(reason: Options['reason']): DiagnosticSentence {
  if (reason === 'timeout') return 'ui.compare.failed';
  if (reason === 'output') return 'ui.compare.output';
  return 'ui.compare.unexpected';
}

function findings(
  root: string,
  values: readonly unknown[],
  redact: SnapshotRedact,
  keptProblems?: ReadonlySet<number>,
) {
  // Decode transport syntax only; the normalized/redacted JSON is then parsed as findings.
  let safe: unknown;
  try {
    safe = JSON.parse(redact(JSON.stringify(values)));
  } catch {
    return { lines: [], subjects: [], keptScene: undefined };
  }
  if (!Array.isArray(safe)) return { lines: [], subjects: [], keptScene: undefined };
  const lines: SafeDiagnostics['findings'][number][] = [];
  const subjects = new Set<string>();
  const sources = new Map<string, string[]>();
  let keptScene: string | undefined;
  for (const [index, value] of safe.entries()) {
    if (!value || typeof value !== 'object') continue;
    const kept = keptProblems?.has(index);
    const scene =
      'scene' in value && typeof value.scene === 'string' && allowedMessage(value.scene)
        ? value.scene
        : undefined;
    let found = location(root, value as Record<string, unknown>, sources);
    let file = found && productPath(root, found.path);
    // A kept scene still has a declaration when its original location cannot be shown.
    if (kept && scene && !file) {
      found = location(root, { scene, detail: t('ui.snapshot.finding.hidden') }, sources);
      file = found?.path;
    }
    if (!file || typeof found?.message !== 'string') continue;
    const path = redact(normalizeSnapshotText(file));
    const message = found.message.trim();
    if (!path || !message) continue;
    if (scene) subjects.add(scene);
    const finding = {
      path,
      line: found.line,
      message: allowedMessage(message)
        ? (message.split('\n')[0] ?? '')
        : t('ui.snapshot.finding.hidden'),
    };
    // Keep the named scene and its finding first so Studio can pair them across capture.
    if (kept && scene && !keptScene) {
      keptScene = scene;
      lines.unshift(finding);
    } else {
      lines.push(finding);
    }
  }
  return { lines, subjects: [...subjects], keptScene };
}

function safeSubjects(values: readonly string[] | undefined, redact: SnapshotRedact): string[] {
  if (!values?.length) return [];
  try {
    const saved: unknown = JSON.parse(redact(JSON.stringify(values)));
    if (Array.isArray(saved))
      return saved.filter(
        (subject): subject is string =>
          typeof subject === 'string' && !!subject && allowedMessage(subject),
      );
  } catch {
    /* Saved context is untrusted diagnostic text too. */
  }
  return [];
}

function keptFindings(values: readonly unknown[], scene: string | undefined) {
  const [first, ...rest] = values;
  return scene && first && typeof first === 'object' ? [{ ...first, scene }, ...rest] : values;
}

function snapshotSentence(
  options: Options,
  hasFindings: boolean,
  keptScene?: string,
): DiagnosticSentence {
  if (keptScene) return 'ui.snapshot.failed.keptScene';
  if (options.sentence && options.sentence !== 'ui.snapshot.failed.keptScene')
    return options.sentence;
  if (options.compare) return compareSentence(options.reason);
  if (options.reason) return `ui.snapshot.failed.${options.reason}`;
  return hasFindings ? 'ui.snapshot.failed.problems' : 'ui.snapshot.failed.empty';
}

/** The only diagnostic value a capture operation may publish. Never retains source strings. */
export function snapshotFailure(
  root: string,
  values: readonly unknown[] = [],
  options: Options = {},
): SafeDiagnostics {
  const access = options.sentence && snapshotAccessSentenceSchema.safeParse(options.sentence);
  if (access?.success)
    return safeDiagnosticsSchema.parse({ findings: [], total: 0, sentence: access.data });
  const redact = options.redact ?? configuredSnapshotRedact(root);
  const savedSubjects = safeSubjects(options.subjects, redact);
  if (options.sentence === 'prototype.checkoutChanged') {
    const valid =
      savedSubjects.length === 2 && savedSubjects.every((sha) => /^[a-f0-9]{4,64}$/.test(sha));
    return safeDiagnosticsSchema.parse({
      findings: [],
      total: 0,
      sentence: valid ? options.sentence : 'ui.snapshot.sourceChanged',
      ...(valid ? { subjects: savedSubjects } : {}),
    });
  }
  const kept = options.sentence === 'ui.snapshot.failed.keptScene';
  // Restore the scene on its original finding before the receiver redacts that finding again.
  const { lines, subjects, keptScene } = findings(
    root,
    kept ? keptFindings(values, options.subjects?.[0]) : values,
    redact,
    kept ? new Set([0]) : options.keptProblems,
  );
  const safe = [...new Set([...(keptScene ? [keptScene] : []), ...subjects, ...savedSubjects])];
  const total = Math.max(
    lines.length,
    Number.isSafeInteger(options.total) && Number(options.total) >= 0 ? Number(options.total) : 0,
  );
  const sentence = snapshotSentence(options, lines.length > 0, keptScene);
  return safeDiagnosticsSchema.parse({
    findings: lines.slice(0, SNAPSHOT_PROBLEM_LIMIT),
    total,
    sentence,
    ...((sentence === 'ui.compare.noFromSnapshot' || sentence === 'ui.compare.noToSnapshot') &&
    options.version !== undefined
      ? { version: options.version }
      : {}),
    ...(safe.length ? { subjects: safe.slice(0, SNAPSHOT_PROBLEM_LIMIT) } : {}),
  });
}

/** Raw process text ends here, before it can become a run, state, error or message. */
export function failedSnapshotResult(
  root: string,
  raw: string,
  compare = false,
  redact: SnapshotRedact = configuredSnapshotRedact(root),
  reason?: 'timeout' | 'output',
): SafeDiagnostics {
  if (reason) return snapshotFailure(root, [], { compare, reason });
  const json = jsonOf(raw) ?? jsonOf(normalizeSnapshotText(raw));
  // Render the child's closed cause locally. Its translated error text never becomes run output.
  const received =
    json?.ok === false ? safeDiagnosticsSchema.safeParse(json.diagnostics).data : undefined;
  const sentence = received?.sentence;
  if (!compare && sentence && snapshotAccessSentenceSchema.safeParse(sentence).success)
    return snapshotFailure(root, [], { sentence });
  if (
    !compare &&
    (sentence === 'prototype.checkoutChanged' || sentence === 'ui.snapshot.failed.keptScene')
  )
    return snapshotFailure(root, received?.findings, {
      redact,
      sentence,
      subjects: received?.subjects,
      total: received?.total,
    });
  const cause =
    compare &&
    (sentence === 'prototype.milestonePending' ||
      (sentence?.startsWith('ui.compare.') &&
        sentence !== 'ui.compare.failed' &&
        sentence !== 'ui.compare.output'))
      ? sentence
      : undefined;
  const servers =
    typeof json?.error === 'string' &&
    /isn't answering|Start the development servers/.test(json.error);
  const values = Array.isArray(json?.problems)
    ? json.problems
    : json
      ? []
      : normalizeSnapshotText(redact(raw))
          .split('\n')
          .map((detail) => ({ detail }));
  return snapshotFailure(root, values, {
    compare,
    redact,
    reason: servers ? 'servers' : undefined,
    sentence: cause,
    version: received?.version,
  });
}
