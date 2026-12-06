// `ape change [id]`: a change of the plan with the context an agent needs to build it, its
// done-when checks (`--check`), or the list of changes. Status is git's and the checks', never
// the files' (docs/plans/work-model.md).
import { createOrm } from '@buffcore/db';
import { type Command, Option } from 'commander';
import { findRoot, loadEnv } from '../project.ts';
import { runChecks } from './change-checks.ts';
import type { Proof } from './change-facts.ts';
import { type Change, type Problem, readChanges } from './change-file.ts';
import { changeFromError } from './change-from-error.ts';
import { addChangeMergeCommand } from './change-merge.ts';
import { currentMigrationClash } from './change-migrations.ts';
import { proveRefactor, writeFacts } from './change-refactor.ts';
import { addTrailersCommand, branchChange, t } from './change-trailers.ts';
import { loadInventory } from './inventory.ts';
import { printJson } from './json.ts';
import { MilestoneVersionsPending, requireLegacyChange } from './prototype/milestone-key.ts';
import { serviceEnvWithExample, unavailableService } from './services/reachability.ts';
import { checkNotice, t as checkT } from './ui/command-environment.en.ts';
import { commandEnvironment } from './ui/command-environment.ts';
import { planExtensionProblems } from './ui/plan-extensions.ts';

export { runChecks } from './change-checks.ts';

/** The parts of `ape manifest --json` a change is resolved against. */
export interface ManifestView {
  modules: { key: string; file: string | null; tables: string[] }[];
  screens: {
    app: { route: string; file: string }[];
    admin: { path: string; screen: string; file: string }[];
  };
  services: { processes: { name: string }[] };
}

/** One thing a change touches: whether it exists yet, and where. */
export interface Touched {
  name: string;
  exists: boolean;
  file?: string;
  module?: string;
}

export interface Check {
  command: string;
  ok: boolean;
  exitCode: number | null;
  /** Whole seconds the command ran, only for a check a signal stopped. */
  seconds?: number;
  /** The signal that stopped it, such as SIGKILL; absent when it ended by itself. */
  signal?: string;
  afterMerge?: true;
  /** The redacted last output lines of a failed command. */
  output?: string;
}

/** Resolve what a change touches against the manifest: what exists (and where), what is new. */
export function resolveTouches(touches: Change['touches'], manifest: ManifestView) {
  const module = (name: string): Touched => {
    const m = manifest.modules.find((x) => x.key === name);
    return m
      ? { name, exists: true, ...(m.file ? { file: m.file } : {}) }
      : { name, exists: false };
  };
  const screen = (name: string): Touched => {
    const app = manifest.screens.app.find((s) => s.route === name);
    const admin = manifest.screens.admin.find((s) => s.path === name || s.screen === name);
    const file = app?.file ?? admin?.file;
    return file ? { name, exists: true, file } : { name, exists: false };
  };
  const table = (name: string): Touched => {
    const m = manifest.modules.find((x) => x.tables.includes(name));
    return m ? { name, exists: true, module: m.key } : { name, exists: false };
  };
  const service = (name: string): Touched => ({
    name,
    exists: manifest.services.processes.some((p) => p.name === name),
  });
  return {
    modules: touches.modules.map(module),
    screens: touches.screens.map(screen),
    tables: touches.tables.map(table),
    services: touches.services.map(service),
  };
}

export interface ChangeOptions {
  check?: boolean;
  json?: boolean;
  /** A refactor's base: the proof compares against its merge base with HEAD (`main` by default). */
  base?: string;
  /** With `new`: the error group a fix change is written from. */
  fromError?: string;
  /** Internal: write this product's facts to the file (the refactor proof, on its base). */
  facts?: string;
  /** False (`--no-service-probe`) skips only the configured services' reachability probe. */
  serviceProbe?: boolean;
}

/** A sealed caller turns the services probe off with the flag or `APE_CHECK_SERVICE_PROBE=off`. */
export function probesServices(options: ChangeOptions, env = process.env): boolean {
  return options.serviceProbe !== false && env.APE_CHECK_SERVICE_PROBE?.toLowerCase() !== 'off';
}

type Touches = ReturnType<typeof resolveTouches>;

/** The result `--json` prints (and the words are made from): a list, or one change. */
export interface ChangeResult {
  ok: boolean;
  message?: string;
  changes?: Pick<Change, 'id' | 'title' | 'milestone' | 'type' | 'dependsOn' | 'file' | 'branch'>[];
  problems?: Problem[];
  change?: Change;
  touches?: Touches;
  checks?: Check[];
  /** A refactor's proof that its behavior is unchanged (with `--check`). */
  proofs?: Proof[];
}

export async function changeResult(
  id: string | undefined,
  options: ChangeOptions,
  load: () => Promise<ManifestView>,
  root = findRoot(),
): Promise<ChangeResult> {
  if (!id && options.check) {
    id = branchChange(root);
    if (!id) return { ok: true, message: t('change.branch.none') };
  }
  try {
    if (id) requireLegacyChange(root, id);
  } catch (error) {
    if (error instanceof MilestoneVersionsPending) return { ok: false, message: error.message };
    throw error;
  }
  const { changes, problems } = await readChanges(root);
  if (!id) {
    const listed = changes.map(({ id, title, milestone, type, dependsOn, file, branch }) => ({
      id,
      title,
      milestone,
      type,
      dependsOn,
      file,
      branch,
    }));
    // The plan's extension list is checked with the change files: an unknown kind is a problem.
    problems.push(...(await planExtensionProblems(root)));
    return { ok: problems.length === 0, changes: listed, problems };
  }
  const own = problems.filter((p) => p.file.startsWith(`plan/changes/${id}-`));
  const change = changes.find((c) => c.id === id);
  if (own.length || !change) {
    if (!own.length) throw new Error(`No change ${id} in plan/changes (ape change lists them)`);
    return { ok: false, problems: own };
  }
  const scope = options.check ? commandEnvironment(root) : undefined;
  if (scope) {
    const message = await currentMigrationClash(root);
    if (message) return { ok: false, message };
    if (probesServices(options)) {
      const env = scope.linked ? scope.environment : serviceEnvWithExample(root, scope.environment);
      const unavailable = await unavailableService(env, root);
      if (unavailable) return { ok: false, message: unavailable };
    }
  }
  const touches = resolveTouches(change.touches, await load());
  const refactor = options.check && change.type === 'refactor';
  const proofs = refactor ? await proveRefactor(root, options.base ?? 'main') : undefined;
  const checks = scope ? await runChecks(change, root, Boolean(options.json), scope) : undefined;
  const ok = (proofs ?? []).every((c) => c.ok) && (checks ?? []).every((c) => c.ok || c.afterMerge);
  const message =
    checks && scope?.linked ? checkNotice(checks.some((c) => c.afterMerge)) : undefined;
  return {
    ok,
    change,
    touches,
    ...(proofs ? { proofs } : {}),
    ...(checks ? { checks } : {}),
    ...(message ? { message } : {}),
  };
}

/** The CLI's action: words for people, `--json` for programs (0 ok, 1 a check failed, 2 couldn't run). */
export async function change(id: string | undefined, options: ChangeOptions): Promise<void> {
  if (options.facts) return writeFacts(findRoot(), options.facts);
  if (id === 'new') return newFromError(options);
  const load: () => Promise<ManifestView> = () => loadInventory();
  if (options.json) return printJson(() => changeResult(id, options, load));
  const result = await changeResult(id, options, load);
  printWords(result);
  if (!result.ok) process.exitCode = 1;
}

/** `ape change new --from-error <group>`: a fix change from an error group in the database. */
async function newFromError(options: ChangeOptions): Promise<void> {
  const write = async () => {
    if (!options.fromError)
      throw new Error('Say what the change is from: ape change new --from-error <group>');
    const root = findRoot();
    const orm = await createOrm({ url: loadEnv(root).DATABASE_URL, entities: [] });
    try {
      return await changeFromError(root, orm.em.fork(), options.fromError);
    } finally {
      await orm.close();
    }
  };
  if (options.json) return printJson(write);
  const { id, file, existed } = await write();
  console.log(existed ? `${id} is this error's change already: ${file}` : `Wrote ${id}: ${file}`);
}

/** `ape change [id] [--check] [--json]` on the CLI's program. */
export function addChangeCommand(program: Command): void {
  const command = program
    .command('change [id]')
    .usage('[id] [--check [--no-service-probe]] [--json] | new --from-error <group>')
    .description(
      "The plan's changes (plan/changes); with an id, the change, its branch and what it touches, resolved against the manifest",
    )
    .option('--check', "run the change's done-when checks; a refactor's proof first")
    .option(
      '--no-service-probe',
      "with --check: don't ask the configured services for a reply first (or APE_CHECK_SERVICE_PROBE=off)",
    )
    .option('--base <ref>', "a refactor's base: its merge base with HEAD (default main)")
    .option('--from-error <group>', 'with `new`: write a fix change from an error group (its id)')
    .addOption(new Option('--facts <file>').hideHelp())
    .option(
      '--json',
      'the result as JSON; exit 0 ok, 1 a check failed or a file is malformed, 2 could not run',
    )
    .action((id: string | undefined, options: ChangeOptions) => change(id, options));
  // `new` is a subcommand beside `trailers` and `merge`, so help and the skills' check see it.
  command
    .command('new')
    .description('Write a fix change from an error group in the development database')
    .option('--from-error <group>', 'the error group (its id; `recent_errors` lists them)')
    .option('--json', 'the result as JSON; exit 0 written, 2 could not run')
    // The parent declares the same flags, and commander gives them to it: read both.
    .action((_options: ChangeOptions, sub: Command) =>
      newFromError(sub.optsWithGlobals<ChangeOptions>()),
    );
  addTrailersCommand(command);
  addChangeMergeCommand(command);
}

function printWords(result: ChangeResult): void {
  if (result.message) console.log(result.message);
  const problems = result.problems ?? [];
  for (const c of result.changes ?? [])
    console.log(`${c.id}  ${c.title}  (${c.type}, ${c.milestone})`);
  if (result.changes?.length === 0 && !problems.length)
    console.log('No changes in plan/changes yet.');
  if (result.change && result.touches)
    printChange(result.change, result.touches, result.checks, result.proofs);
  for (const p of problems) console.log(`✗ ${p.file}: ${p.field}: ${p.message}`);
}

function printChange(c: Change, touches: Touches, checks?: Check[], proofs?: Proof[]): void {
  console.log(`${c.id}  ${c.title}  (${c.type}, milestone: ${c.milestone})`);
  console.log(`File    ${c.file}\nBranch  ${c.branch}`);
  if (c.dependsOn.length) console.log(`After   ${c.dependsOn.join(', ')}`);
  const rows = (['modules', 'screens', 'tables', 'services'] as const).flatMap((kind) =>
    touches[kind].map(
      (t) =>
        `  ${kind.slice(0, -1).padEnd(7)} ${t.name}  ${t.exists ? (t.file ?? `in ${t.module}`) : 'new'}`,
    ),
  );
  if (rows.length) console.log(`Touches\n${rows.join('\n')}`);
  console.log(`Done when\n${c.doneWhen.map((d) => `  ${d}`).join('\n')}\n\n${c.body}`);
  const mark = (ok: boolean) => (ok ? '✓' : '✗');
  if (proofs) {
    const lines = proofs.map((p) => `${mark(p.ok)} ${p.name}${p.detail ? `: ${p.detail}` : ''}`);
    console.log(`\nRefactor (against the base)\n${lines.join('\n')}`);
  }
  if (checks)
    console.log(
      `\n${checks.map((k) => (k.afterMerge ? checkT('checks.snapshot.afterMerge') : `${mark(k.ok)} ${k.command}`)).join('\n')}`,
    );
}
