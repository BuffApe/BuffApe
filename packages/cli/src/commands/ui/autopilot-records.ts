import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { type AutoChoice, autoChoicesSchema } from '@buffcore/contracts/workbench';
import { z } from 'zod';
import { requireLegacyChange } from '../prototype/milestone-key.ts';
import { hostGit, hostGitSync, localGitEnv } from '../safe-git.ts';
import { boundedText, FileTooLarge } from './bounded-text.ts';
import { plainPath } from './chat/store.ts';
import { fullSha, receiptText, refusalCode } from './merge-authority.ts';

const change = z.string().regex(/^C-\d{3,}$/);
/** The one open question to the host for a change: answered by observing main; only a refusal, a rewound main or an explicit Merge past the bound asks again. */
const pendingSchema = z.object({
  change,
  head: fullSha,
  askedAt: z.iso.datetime(),
  // A record from an earlier build holds a number; it is read as its string.
  revision: z.union([z.string().min(1), z.number().int().nonnegative().transform(String)]),
  main: fullSha,
  automatic: z.literal(true).optional(),
  published: z.literal(true).optional(),
  /** SHA-256 of the claim only the host was given; the claim itself is never kept. */
  claimHash: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
});
const outcomeFacts = { change, head: fullSha, at: z.iso.datetime() };
/** What became of a head: the host's merge (seen in main) or its refusal of the ask. */
const outcomeSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    ...outcomeFacts,
    kind: z.literal('merged'),
    commit: fullSha,
    receipt: receiptText.optional(),
  }),
  z.strictObject({ ...outcomeFacts, kind: z.literal('refused'), code: refusalCode }),
]);
/**
 * The studio's own merge of a change, one per change, replaced by its next merge: `run` names the
 * studio process that started it, `head` is the branch head it merged, and `detail` (the
 * redacted, bounded line a refusal showed) is set when it ended refused. A merge that succeeded
 * leaves none.
 * The file is not trusted: control characters are dropped, a long line is cut, a bad entry is
 * skipped and only the last few are kept.
 */
export const localKept = 10;
export const cleanLine = (text: string) =>
  text.replace(/(?!\n)\p{Cc}|\p{Cf}/gu, ' ').slice(0, 8192);
const localSchema = z.strictObject({
  change,
  head: fullSha,
  at: z.iso.datetime(),
  run: z.string().min(1).max(100),
  detail: z.string().transform(cleanLine).optional(),
});
const localList = z.array(z.unknown()).transform((list) =>
  list
    .flatMap((entry) => {
      const parsed = localSchema.safeParse(entry);
      return parsed.success ? [parsed.data] : [];
    })
    .slice(-localKept),
);
const recordSchema = z.strictObject({
  choices: autoChoicesSchema,
  pending: z.array(pendingSchema),
  outcomes: z.array(outcomeSchema).default([]),
  local: localList.default([]),
});
export type LocalMerge = z.infer<typeof localSchema>;
export type PendingMerge = z.infer<typeof pendingSchema>;
export type MergeOutcome = z.infer<typeof outcomeSchema>;
export type StudioRecord = z.infer<typeof recordSchema>;
const recordLocations = new Map<string, { directory: string; file: string }>();

function recordPath(root: string): string {
  const key = resolve(root);
  let location = recordLocations.get(key);
  if (!location) {
    location = recordLocation(key);
    recordLocations.set(key, location);
  }
  // Recheck filesystem links on every access, even when the Git-derived location is cached.
  return plainPath(join(plainPath(location.directory), location.file));
}

const locationOf = (common: string, product: string) => ({
  directory: join(common, 'ape-autopilot'),
  file: `${createHash('sha256').update(product).digest('hex')}.json`,
});

/** Whether the record's place is known, so a state read needs no Git for it. */
export const recordKnown = (root: string): boolean => recordLocations.has(resolve(root));

const priming = new Set<string>();
/**
 * Read the record's place without blocking the event loop: the studio does it at its start and in
 * each refresh until it is known (a checkout's Git directory and product prefix never change), so a
 * state read starts no process for it.
 */
export async function primeRecordLocation(root: string): Promise<void> {
  const key = resolve(root);
  if (recordLocations.has(key) || priming.has(key)) return;
  priming.add(key);
  try {
    const git = async (args: string[]) =>
      (await hostGit(key, args, { timeout: 10_000, env: localGitEnv })).trim();
    const [common, product] = await Promise.all([
      git(['rev-parse', '--path-format=absolute', '--git-common-dir']),
      git(['rev-parse', '--show-prefix']),
    ]);
    recordLocations.set(key, locationOf(common, product));
  } catch {
    // Unreadable now: the next refresh tries again, and the record is unknown meanwhile.
  } finally {
    priming.delete(key);
  }
}

function recordLocation(root: string): { directory: string; file: string } {
  const git = (args: string[]) =>
    hostGitSync(root, args, { timeout: 2_000, env: localGitEnv }).trim();
  return locationOf(
    git(['rev-parse', '--path-format=absolute', '--git-common-dir']),
    git(['rev-parse', '--show-prefix']),
  );
}

/** A damaged record is unknown; it must not be replaced by a new automatic action. */
export function readRecord(root: string, limit?: number): StudioRecord | undefined {
  try {
    const file = recordPath(root);
    const value: unknown = existsSync(file)
      ? JSON.parse(limit === undefined ? readFileSync(file, 'utf8') : boundedText(file, limit))
      : [];
    return Array.isArray(value)
      ? { choices: autoChoicesSchema.parse(value), pending: [], outcomes: [], local: [] }
      : recordSchema.parse(value);
  } catch (error) {
    if (error instanceof FileTooLarge) throw error;
    return undefined;
  }
}

export const readAutoChoices = (root: string): AutoChoice[] | undefined =>
  readRecord(root)?.choices;

const staleAfter = 10_000;
const waitFor = 2_000;
const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Held for milliseconds around one read-change-write; a crashed holder is replaced after 10 s. */
function exclusive<T>(lock: string, action: () => T, wait: number): T {
  const owner = randomUUID();
  const until = Date.now() + wait;
  for (;;) {
    try {
      writeFileSync(lock, owner, { flag: 'wx' });
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      try {
        if (Date.now() - statSync(lock).mtimeMs > staleAfter) unlinkSync(lock);
      } catch {
        // Released or replaced meanwhile: try again.
      }
      if (Date.now() >= until) throw new Error('autopilot_record_busy');
      sleep(10);
    }
  }
  try {
    return action();
  } finally {
    try {
      if (readFileSync(lock, 'utf8') === owner) unlinkSync(lock);
    } catch {
      // Replaced or already gone: never ours to remove.
    }
  }
}

/** A scanner or an editor can hold the file for a moment on Windows: a few short tries. */
function replaceFile(temporary: string, file: string): void {
  for (let n = 1; ; n++) {
    try {
      renameSync(temporary, file);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (n < 5 && (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES')) {
        sleep(20 * n);
        continue;
      }
      try {
        unlinkSync(temporary);
      } catch {
        // Already gone.
      }
      throw error;
    }
  }
}

/**
 * The only writer of the record. It reads inside the lock, applies a pure function and writes
 * atomically; returning undefined leaves the file alone. Returns whether the file changed. `wait`
 * is how long a busy lock is waited for here: the event loop does not move meanwhile, so a caller
 * that can afford to wait longer passes 0 and tries again between its own pauses.
 */
export function updateRecord(
  root: string,
  apply: (record: StudioRecord) => StudioRecord | undefined,
  wait = waitFor,
): boolean {
  const file = recordPath(root);
  mkdirSync(join(file, '..'), { recursive: true });
  return exclusive(
    join(file, '..', 'ape-autopilot-record.lock'),
    () => {
      const current = readRecord(root);
      if (!current) throw new Error('autopilot_record_unknown');
      const next = apply(current);
      if (!next) return false;
      const record = recordSchema.parse(next);
      const temporary = `${file}.${randomUUID()}.tmp`;
      // Repositories that never delegated a merge keep the original format.
      const value =
        record.pending.length || record.outcomes.length || record.local.length
          ? record
          : record.choices;
      writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx' });
      replaceFile(temporary, file);
      return true;
    },
    wait,
  );
}

export function recordAutoChoice(root: string, choice: AutoChoice): void {
  if (choice.change) requireLegacyChange(root, choice.change);
  updateRecord(root, (record) => ({
    ...record,
    choices: [
      ...record.choices.filter(
        (item) => item.step !== choice.step || item.change !== choice.change,
      ),
      choice,
    ],
  }));
}
