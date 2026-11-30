// `ape prototype data [--change <id>] [--check]`: compare the sample model with a change's
// one approved prototype version, read from the repository's record.
import { findRoot } from '../../project.ts';
import { printJson } from '../json.ts';
import { accessDenied } from './access-denied.ts';
import { dataFileChanges, dataGitBytes, sharedDataAuthors } from './data-history.ts';
import { type DataChange, type DataModel, modelChanges } from './data-model.ts';
import { locale, number, t } from './messages.ts';
import { readModel } from './sample-data.ts';
import { approvedVersion, versionSnapshot } from './versions.ts';

export { readModel } from './sample-data.ts';

export interface DataFlags {
  /** The change whose approved version to compare with. */
  change?: string;
  /** Fail (exit 1) when changes against that commit remain unexplained. */
  check?: boolean;
  json?: boolean;
}

/** What `ape prototype data --json` prints (AI_NATIVE.md). */
export interface DataResult extends DataModel {
  /** False only with `--check` when this change has unapproved data edits. */
  ok: boolean;
  /** The approved commit and its snapshot; null without `--change`. */
  against: { commit: string; snapshot: string } | null;
  /** Model differences from the approved model that no named other change explains (the gate follows `ownFiles`); empty without `--change`. */
  changes: DataChange[];
  /** Added records and fields that a named other change made on main. */
  excused: (DataChange & { change: 'added'; by: string[] })[];
  /** Sample files this change's own commits touched after its approval; they block `--check`. */
  ownFiles: string[];
  /** Sample files that arrived through history shared with main and no own commit touched. */
  mainFiles: string[];
}

async function compareData(root: string, change: string, check: boolean) {
  const approved = approvedVersion(root, change);
  const before = versionSnapshot(root, approved.commit, approved, dataGitBytes);
  const model = await readModel(root);
  const differences = modelChanges(before.model, model);
  const commit = dataGitBytes(root, ['rev-parse', '--short', approved.commit]).toString().trim();
  const against = { commit, snapshot: before.snapshot };
  const history = await dataFileChanges(root, approved.commit, change).catch((cause: unknown) => {
    if (check) throw cause;
  });
  if (!history)
    return { ...model, against, changes: differences, excused: [], ownFiles: [], mainFiles: [] };

  const { ownFiles, mainFiles, shared } = history;
  // Repeated export names cannot identify which file supplied the difference.
  const files = new Map<string, string | undefined>();
  for (const { name, file } of model.records) files.set(name, files.has(name) ? undefined : file);
  const sharedFiles = new Set(mainFiles);
  const fromMain = (difference: DataChange) =>
    difference.change === 'added' && sharedFiles.has(files.get(difference.record) ?? '');
  const authors = differences.some(fromMain)
    ? await sharedDataAuthors(root, approved.commit, shared, change)
    : new Map<string, Set<string>>();
  const changes: DataResult['changes'] = [];
  const excused: DataResult['excused'] = [];
  for (const difference of differences) {
    const by = fromMain(difference) ? authors.get(files.get(difference.record) ?? '') : undefined;
    if (difference.change === 'added' && by?.size)
      excused.push({ ...difference, change: 'added', by: [...by] });
    else changes.push(difference);
  }
  return { ...model, against, changes, excused, ownFiles, mainFiles };
}

/** The model now, compared with the commit's when there is one. */
export async function dataResult(root: string, flags: DataFlags): Promise<DataResult> {
  if (flags.check && !flags.change) throw new Error(t('prototype.checkChange'));
  if (!flags.change)
    return {
      ok: true,
      ...(await readModel(root)),
      against: null,
      changes: [],
      excused: [],
      ownFiles: [],
      mainFiles: [],
    };
  const change = flags.change;
  try {
    const compared = await compareData(root, change, Boolean(flags.check));
    return { ...compared, ok: !(flags.check && compared.ownFiles.length > 0) };
  } catch (cause) {
    if (!flags.check) throw cause;
    if (accessDenied(cause)) throw new Error(t('prototype.dataAccess', { change }), { cause });
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw new Error(t('prototype.dataUnknown', { change, detail }), { cause });
  }
}

function printModel(result: DataResult): void {
  console.log(t('prototype.summary', { count: number(result.records.length) }));
  for (const record of result.records) {
    console.log(
      `\n  ${t('prototype.recordRows', { name: record.name, file: record.file, count: number(record.rows.length) })}`,
    );
    for (const f of record.fields)
      console.log(
        `    ${f.name.padEnd(16)} ${f.type}, ${t(f.required ? 'prototype.required' : 'prototype.optional')}${f.example === undefined ? '' : `  ${t('prototype.example', { value: JSON.stringify(f.example).slice(0, 60) })}`}`,
      );
  }
  if (result.relationships.length > 0) console.log(`\n${t('prototype.relationships')}`);
  for (const r of result.relationships) console.log(`  ${r.words}`);
}

function printComparison(result: DataResult, check: boolean): void {
  if (!result.against) return;
  const { commit, snapshot } = result.against;
  const against = t('prototype.against', { commit, snapshot });
  if (result.ownFiles.length > 0) {
    console.log(`\n${t('prototype.dataOwn')}`);
    for (const file of result.ownFiles) console.log(`  ${file}`);
  }
  if (!check && result.changes.length > 0) {
    console.log(`\n${t('prototype.changes', { against })}`);
    for (const c of result.changes)
      console.log(
        `  ${c.change} ${c.record}${c.field ? `.${c.field}` : ''}${c.from ? `: ${c.from} → ${c.to}` : ''}`,
      );
  } else if (!result.ownFiles.length && !result.mainFiles.length) {
    console.log(`\n${t('prototype.noChanges', { against })}`);
  }
  if (result.mainFiles.length > 0)
    console.log(
      t('prototype.dataMain', {
        count: result.mainFiles.length,
        files: new Intl.ListFormat(locale()).format(result.mainFiles),
      }),
    );
}

/** `ape prototype data [--change <id>] [--check] [--json]` */
export async function data(flags: DataFlags = {}): Promise<void> {
  const work = () => dataResult(findRoot(), flags);
  if (flags.json) return printJson(work);
  try {
    const result = await work();
    printModel(result);
    printComparison(result, Boolean(flags.check));
    if (!result.ok) {
      console.log(`\n${t('prototype.drift')}`);
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}
