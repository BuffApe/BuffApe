// What each of the workbench's buttons runs, and how its result reads. A command is an `ape`
// command (with `--json` where it has it) or the product's `pnpm verify`, always as an argument
// list, never a shell line: the server form's words can't become a second command.
import type { CommandRun, RunSummary, ServerForm } from '@buffcore/admin-shell/workbench';
import { createI18n } from '@buffcore/i18n';
import type { ReviewProof } from '../prototype/review-snapshot.ts';
import type { DeployOutcome } from '../server/deploy-result.ts';
import { checkNotice } from './command-environment.en.ts';
import { en } from './commands.en.ts';
import { es } from './commands.es.ts';
import { platformCommand } from './platform-commands.ts';
import type { SnapshotProgress } from './snapshot-progress.ts';

export interface CommandSpec {
  onSnapshotProgress?: (progress: SnapshotProgress) => void;
  snapshotRunId?: string;
  limits?: { timeoutMs: number; maxOutputBytes: number };
  reviewProof?: ReviewProof;
  program: 'ape' | 'pnpm' | 'shell';
  args: string[];
  /** It prints one JSON result on stdout. */
  json: boolean;
  /** Selected by the studio, never supplied by a request. */
  cwd?: string;
  environment?: NodeJS.ProcessEnv;
  /** Code-owned agent-turn overlay. The default launcher passes only known settings. */
  env?: NodeJS.ProcessEnv;
  /** Internal validation, never request data: reports stay under Git's ignored storage. */
  validationCommit?: string;
}

/** What the workbench knows when a button is pressed. */
export interface CommandContext {
  seeds: readonly string[];
  scenes?: readonly string[] | undefined;
  changes: readonly string[];
  server?: ServerForm | undefined;
}

const messages = createI18n({ catalogs: [{ en, es }] });
/** The words' language: Spanish when LC_ALL, else LANG, starts with es. */
export const commandLocale = () =>
  /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en';
export const commandT = (key: keyof typeof en, values?: Record<string, unknown>) =>
  messages.t(commandLocale(), key, values);

const PLATFORMS = ['web', 'android', 'ios'];
/** An SSH destination, a domain or an address: no spaces, never an option. */
const WORD = /^[A-Za-z0-9._@:[\]-]+$/;
const word = (s: string | undefined) => {
  const v = s?.trim() ?? '';
  return WORD.test(v) && !v.startsWith('-') ? v : null;
};

/**
 * The studio's snapshot gives each scene this long to draw (seconds); the command's own default
 * (30) is for a quick run in a terminal, and a long list of a real product needs more.
 */
export const STUDIO_SCENE_TIMEOUT_SECONDS = 120;

const ape = (args: string[], json = false): CommandSpec => ({ program: 'ape', args, json });

/** The command a button's id runs, or null when the id (or what it needs) isn't valid. */
export function commandFor(id: string, ctx: CommandContext): CommandSpec | null {
  const [kind, arg] = id.split(/:(.*)/s) as [string, string | undefined];
  if (kind === 'version' || kind === 'compare') return prototypeCommand(kind, arg, ctx);
  switch (kind) {
    case 'verify':
      // `run`: without a verify script pnpm would run a program named verify instead.
      return { program: 'pnpm', args: ['run', 'verify'], json: false };
    case 'migrate':
      return ape(['migrate']);
    case 'seed':
      return arg && ctx.seeds.includes(arg) ? ape(['seed', arg]) : null;
    case 'change':
      return arg && ctx.changes.includes(arg)
        ? ape(['change', arg, '--check', '--json'], true)
        : null;
    case 'design-check':
      return ape(['design', 'check', '--json'], true);
    case 'snapshot':
      return ape(
        [
          'prototype',
          'snapshot',
          ...(ctx.scenes ?? (arg === undefined ? [] : arg.split(','))).flatMap((scene) => [
            '--scene',
            scene,
          ]),
          '--scene-timeout',
          String(STUDIO_SCENE_TIMEOUT_SECONDS),
          '--own-first',
          '--json',
        ],
        true,
      );
    case 'build':
      return arg && PLATFORMS.includes(arg) ? ape(['build', arg, '--json'], true) : null;
    case 'server-setup': {
      const destination = word(ctx.server?.destination);
      const address = word(ctx.server?.address);
      if (!destination || !address) return null;
      const flag = ctx.server?.addressKind === 'network' ? '--network-only' : '--domain';
      return ape(['server', 'setup', destination, flag, address]);
    }
    case 'deploy': {
      const destination = word(ctx.server?.destination);
      return destination ? ape(['deploy', destination, '--json'], true) : null;
    }
    case 'enable':
    case 'disable':
      return platformCommand(kind, arg);
    case 'backup-test':
      return ape(['backup', 'test', '--json'], true);
    case 'backup-list':
      return ape(['backup', 'list']);
    default:
      return null;
  }
}

/** The JSON a `--json` command printed, if it printed one. */
export function jsonOf(stdout: string): Record<string, unknown> | null {
  const start = stdout.indexOf('{');
  if (start < 0) return null;
  try {
    return JSON.parse(stdout.slice(start)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

const summary = (key: string, values?: Record<string, number>): RunSummary => ({
  key: `workbench.summary.${key}`,
  ...(values ? { values } : {}),
});

/** `ape deploy --json`'s `result`, in the workbench's words; `failed` keeps its exit code. */
const DEPLOYED: Partial<Record<DeployOutcome, string>> = {
  deployed: 'deployed',
  unchanged: 'deployed',
  rolled_back: 'rolledBack',
  refused: 'refused',
};

/** A finished command's result: passed or failed by its exit code, in words from its JSON. */
export function resultOf(
  id: string,
  code: number,
  stdout: string,
  selectedScenes = false,
): Pick<CommandRun, 'state' | 'summary' | 'files' | 'output'> {
  const state = code === 0 ? 'passed' : 'failed';
  const plain = {
    state,
    summary: code === 0 ? summary('done') : summary('exit', { code }),
  } as const;
  const kind = id.split(':')[0];
  const json = jsonOf(stdout);
  if (!json)
    return ['snapshot', 'post-merge', 'compare'].includes(kind ?? '')
      ? { ...plain, state: 'failed' }
      : plain;
  // A refused platform change: the sentence `ape` printed is the run's output.
  if (
    ['enable', 'disable'].includes(kind ?? '') &&
    json.ok === false &&
    typeof json.error === 'string'
  )
    return { state: 'failed', summary: summary('refused'), output: json.error.slice(0, 300) };
  if (json.error && code === 2) return { state, summary: summary('refused') };
  const list = (k: string) => (Array.isArray(json[k]) ? (json[k] as unknown[]) : null);
  const checks = list('checks') as { ok: boolean; afterMerge?: boolean }[] | null;
  const problems = list('problems');
  switch (kind) {
    case 'compare':
      return code === 0 && !json.error && json.ok !== false
        ? { ...plain, output: JSON.stringify(json) }
        : { ...plain, state: 'failed' };
    case 'change':
      return (
        changeChecks(state, checks, typeof json.message === 'string' ? json.message : undefined) ??
        plain
      );
    case 'design-check':
      return problems ? { state, summary: summary('problems', { count: problems.length }) } : plain;
    case 'snapshot':
    case 'post-merge':
      return snapshotResult(code, json, problems, kind === 'snapshot' && selectedScenes);
    case 'build':
      return code === 0
        ? { state, summary: summary('built'), files: (list('outputs') ?? []) as string[] }
        : plain;
    case 'deploy': {
      const key = DEPLOYED[json.result as DeployOutcome];
      return key ? { state, summary: summary(key) } : plain;
    }
    default:
      return plain;
  }
}

function snapshotResult(
  code: number,
  json: Record<string, unknown>,
  problems: unknown[] | null,
  selected = false,
) {
  const partial =
    selected &&
    ((typeof json.scene === 'string' && json.scene.length > 0) ||
      (Array.isArray(json.scene) &&
        json.scene.length > 0 &&
        json.scene.every((s) => typeof s === 'string' && s.length > 0)));
  const passed =
    code === 0 &&
    json.ok === true &&
    json.remade === false &&
    (json.scene === null || partial) &&
    problems?.length === 0;
  return {
    state: passed ? ('passed' as const) : ('failed' as const),
    summary: summary('problems', { count: problems?.length ?? 0 }),
    ...(typeof json.folder === 'string' ? { files: [json.folder] } : {}),
  };
}

function prototypeCommand(
  kind: string,
  arg: string | undefined,
  ctx: CommandContext,
): CommandSpec | null {
  if (kind === 'version') {
    return arg && /^C-\d{3,}$/.test(arg) && ctx.changes.includes(arg)
      ? ape(['prototype', 'version', arg, '--why', commandT('ui.prototype.reason'), '--json'], true)
      : null;
  }
  const parts = arg?.split(':') ?? [];
  const [change, a, b] = parts;
  return parts.length === 3 &&
    change &&
    /^C-\d{3,}$/.test(change) &&
    ctx.changes.includes(change) &&
    a &&
    b &&
    [a, b].every(
      (v) => /^[1-9]\d*$/.test(v) && Number.isSafeInteger(Number(v)) && String(Number(v)) === v,
    )
    ? ape(['prototype', 'compare', change, a, b, '--json'], true)
    : null;
}

function changeChecks(
  state: 'passed' | 'failed',
  checks: { ok: boolean; afterMerge?: boolean }[] | null,
  notice?: string,
) {
  if (!checks) return undefined;
  return {
    state,
    summary: summary('checks', {
      passed: checks.filter((c) => c.ok && !c.afterMerge).length,
      total: checks.filter((c) => !c.afterMerge).length,
    }),
    ...(notice || checks.some((c) => c.afterMerge) ? { output: notice ?? checkNotice(true) } : {}),
  };
}
