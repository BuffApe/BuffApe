import { createInterface } from 'node:readline/promises';
import {
  approvalHolds,
  isAiSignature,
  type PrototypeVersions,
} from '@buffcore/contracts/approvals';
import type { Command } from 'commander';
import { findRoot } from '../../project.ts';
import { ruleT } from '../approval-rules.ts';
import { type JsonResult, printJson } from '../json.ts';
import { reopenAndSave } from '../ui/reopen-route.ts';
import { captureCompareCommand, printCommandFailure } from '../ui/snapshot-diagnostics-command.ts';
import { compareVersions, sameWords } from './compare.ts';
import { parseVersion } from './compare-failure.ts';
import { noCritique } from './critique-gate.ts';
import { number, t } from './messages.ts';
import { reopenT } from './reopen-messages.ts';
import { git } from './report.ts';
import { refuseOlder } from './supersede.ts';
import {
  approveVersion,
  heldOnly,
  listVersions,
  pickVersion,
  readVersions,
  recordFromCommand,
  VersionRefusal,
  type VersionRow,
} from './versions.ts';

interface Flags {
  json?: boolean;
  version?: string;
  why?: string;
}

/** Keep record refusals distinct from failures to run, in both output modes. */
async function run<T extends JsonResult>(
  flags: Flags,
  work: () => Promise<T>,
  print: (result: T) => void,
): Promise<void> {
  const result = async () => {
    try {
      return await work();
    } catch (error) {
      if (error instanceof VersionRefusal) return { ok: false, error: error.message };
      throw error;
    }
  };
  if (flags.json) return printJson(result);
  try {
    const value = await result();
    process.exitCode = value.ok ? 0 : 1;
    if ('error' in value) console.error(value.error);
    else print(value as T);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}

export function printVersions(records: VersionRow[]): void {
  for (const record of records)
    for (const version of record.versions) {
      console.log(
        t('prototype.row', {
          change: record.change,
          version: number(version.version),
          approved:
            version.version === record.approved?.version &&
            approvalHolds(record.approved.approval, new Date())
              ? record.approved.approval.signatures.some(isAiSignature)
                ? reopenT('reopen.aiMark')
                : t('prototype.mark')
              : '',
          commit: version.commit,
          why: version.why,
        }),
      );
    }
  const refusal = records.find((record) => record.approvalRefusal)?.approvalRefusal;
  if (refusal) console.log(refusal);
}

/** A person reopens an AI approval (S4): the version waits for a person's approval again. */
export async function reopen(change: string): Promise<void> {
  return run(
    {},
    async () => {
      if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error(t('prototype.person'));
      const root = findRoot();
      let by = '';
      try {
        by = git(root, ['config', 'user.email']);
      } catch {
        // No identity: the shared write refuses with its own sentence.
      }
      // The same isolated commit as the studio's Reopen, saying who and when.
      return { ok: true, record: await reopenAndSave(root, change, by) };
    },
    () => console.log(reopenT('reopen.done', { change })),
  );
}

/** Presence is checked at the terminal door; the shared write has no terminal dependency. */
export async function approve(change: string, flags: Flags = {}): Promise<void> {
  return run(
    flags,
    async () => {
      if (flags.json || !process.stdin.isTTY || !process.stdout.isTTY)
        throw new Error(t('prototype.person'));
      const root = findRoot();
      const record = readVersions(root, change);
      const held = !!record.approved && approvalHolds(record.approved.approval, new Date());
      // Beside a held approval the bare command means the newest version, which replaces the held
      // one only once the rule holds.
      const wanted =
        flags.version !== undefined
          ? Number(flags.version)
          : held
            ? undefined
            : record.approved?.version;
      if (held) refuseOlder(record, wanted);
      const version = pickVersion(record, wanted);
      const by = git(root, ['config', '--get', 'user.email']).trim();
      if (!by) throw new Error(t('prototype.identity'));
      const terminal = createInterface({ input: process.stdin, output: process.stdout });
      try {
        const answer = await terminal.question(
          t('prototype.confirm', { change, version: number(version.version) }),
        );
        if (answer !== change) throw new VersionRefusal(t('prototype.cancelled'));
        return { ok: true, record: approveVersion(root, change, version.version, by, new Date()) };
      } finally {
        terminal.close();
      }
    },
    ({ record }) => {
      const round = record.pending ?? record.approved;
      console.log(
        !record.pending && round && approvalHolds(round.approval, new Date())
          ? t('prototype.savedApproval', { change, version: number(round.version) })
          : ruleT('approvals.saved', { change, version: number(round?.version ?? 0) }),
      );
    },
  );
}

function printComparison(result: ReturnType<typeof compareVersions>): void {
  const same = sameWords(result);
  if (same) {
    console.log(same);
    return;
  }
  console.log(JSON.stringify(result.changes, null, 2));
  console.log(
    t('prototype.design', { ...result.design, changed: JSON.stringify(result.design.changed) }),
  );
  console.log(
    t('prototype.scenes', {
      added: result.scenes.added.join(', '),
      removed: result.scenes.removed.join(', '),
    }),
  );
}

/** Register the repository's version doors. There is deliberately no MCP approval door. */
export function addVersionCommands(prototype: Command): void {
  prototype
    .command('version <change...>')
    .description(t('prototype.versionHelp'))
    .requiredOption('--why <line>', t('prototype.whyHelp'))
    .option('--json', t('prototype.jsonHelp'))
    .action(makeVersion);
  prototype
    .command('approve <change>')
    .description(t('prototype.approveHelp'))
    .option('--version <n>', t('prototype.numberHelp'))
    .option('--json', t('prototype.jsonHelp'))
    .action(approve);
  prototype.command('reopen <change>').description(reopenT('reopen.help')).action(reopen);
  prototype
    .command('versions [change]')
    .description(t('prototype.versionsHelp'))
    .option('--json', t('prototype.jsonHelp'))
    .action((change: string | undefined, flags: Flags) =>
      run(
        flags,
        async () => ({
          ok: true,
          changes: listVersions(findRoot(), change).map((r) => heldOnly(r)),
        }),
        ({ changes }) => printVersions(changes),
      ),
    );
  prototype
    .command('compare <change> <a> [b]')
    .description(t('prototype.compareHelp'))
    .option('--json', t('prototype.jsonHelp'))
    .action(compareCommand);
}

type Recorded = {
  ok: true;
  record?: PrototypeVersions;
  records?: PrototypeVersions[];
  /** Said when no critique is on file: recorded, not refused. */
  note?: string;
};

/** One change answers `record`, as before; several answer `records`, in the order named. */
function makeVersion(changes: string[], flags: Flags): Promise<void> {
  return run(
    flags,
    async (): Promise<Recorded> => {
      const root = findRoot();
      const records = await recordFromCommand(root, changes, flags.why ?? '');
      const [record] = records;
      const answer: Recorded =
        changes.length === 1 && record ? { ok: true, record } : { ok: true, records };
      const note = noCritique(root);
      if (note) answer.note = note;
      return answer;
    },
    ({ record, records = record ? [record] : [], note }) => {
      for (const { change, versions } of records)
        console.log(
          t('prototype.recorded', { change, version: number(versions.at(-1)?.version ?? 0) }),
        );
      if (note) console.log(note);
    },
  );
}

async function compareCommand(
  change: string,
  a: string,
  b: string | undefined,
  flags: Flags,
): Promise<void> {
  const captured = await captureCompareCommand(
    () =>
      compareVersions(
        findRoot(),
        change,
        parseVersion(a),
        b === undefined ? undefined : parseVersion(b),
      ),
    findRoot,
  );
  if (captured.kind !== 'passed') return printCommandFailure(captured, flags.json);
  if (flags.json) process.stdout.write(`${JSON.stringify(captured.result, null, 2)}\n`);
  else printComparison(captured.result);
  process.exitCode = 0;
}
