// `ape mcp`'s tools for the chain (plan, design system, prototype, services, deploy): each runs the
// CLI's own command with `--json` and returns its JSON, so an agent and a person get one result.
import { execFile } from 'node:child_process';
import { WORK } from '@buffcore/contracts/workbench';
import { z } from 'zod';
import { t } from './prototype/messages.ts';
import { whoToolDescription } from './who.ts';

export type ApeRun = (
  args: string[],
  cwd: string,
) => Promise<{ code: number | null; stdout: string; stderr: string }>;

// `ape mcp` runs as `node <bin>/ape.mjs mcp` (.mcp.json, opencode.json, .codex/config.toml).
const nodeApe: ApeRun = (args, cwd) =>
  new Promise((resolve) => {
    execFile(
      process.execPath,
      [process.argv[1] as string, ...args],
      { cwd, maxBuffer: 64 * 1024 * 1024, timeout: 30 * 60_000 },
      (error, stdout, stderr) => {
        const code = error ? (typeof error.code === 'number' ? error.code : null) : 0;
        resolve({ code, stdout, stderr });
      },
    );
  });

/** Run `ape <args> --json` in the product: its JSON, or what it said when it printed none. */
export async function apeJson(args: string[], cwd: string, run = nodeApe): Promise<string> {
  const { code, stdout, stderr } = await run([...args, '--json'], cwd);
  if (stdout.trim()) return stdout.trim();
  return `ape ${args.join(' ')} exited ${code ?? 'without a code'}:\n${stderr.trim().slice(-3000)}`;
}

// A value that becomes one argument: never an option (no leading -), no spaces.
const arg = (what: string) =>
  z
    .string()
    .regex(/^[\w@.:/^~*-]+$/)
    .refine((s) => !s.startsWith('-'), 'not an option')
    .describe(what);

/** One tool: its description, input, the command it runs, and whether it only reads. */
interface CommandTool {
  description: string;
  input: Record<string, z.ZodType>;
  args: (input: Record<string, unknown>) => string[];
  readOnly: boolean;
  /** It changes what the product's users get: the agent asks the person first. */
  destructive?: boolean;
}

const opt = (flag: string, value: unknown) => (value ? [flag, String(value)] : []);

export const COMMAND_TOOLS: Record<string, CommandTool> = {
  agents_who: {
    description: whoToolDescription(),
    input: { work: z.enum([...WORK, 'loop']).optional() },
    args: ({ work }) => ['who', ...(work ? [String(work)] : [])],
    readOnly: true,
  },
  change_show: {
    description:
      "`ape change [id] --json`: with no id, the plan's changes (plan/changes) and any malformed file; with an id, the change, its branch and what it touches resolved against the manifest (exists, and where, or new).",
    input: { id: arg('A change id, e.g. C-012').optional() },
    args: ({ id }) => ['change', ...(id ? [String(id)] : [])],
    readOnly: true,
  },
  change_check: {
    description:
      "`ape change <id> --check --json`: run the change's done-when checks (a refactor's proof first) and say which passed.",
    input: { id: arg('A change id, e.g. C-012') },
    args: ({ id }) => ['change', String(id), '--check'],
    readOnly: false,
    // It runs the change's doneWhen commands in a shell: never without a person's yes.
    destructive: true,
  },
  design_check: {
    description:
      "`ape design check --json`: the screens, design/components/ and the design contract (DESIGN.md's sections, manifest.json) held to the design system (no raw colors, fonts or sizes, only design-system components, a showcase scene for each component); the problems and the design system's hash.",
    input: {},
    args: () => ['design', 'check'],
    readOnly: true,
  },
  design_diff: {
    description:
      "`ape design diff --against <commit> --json`: the tokens and components changed since that commit's snapshot (its design.json), and the scenes they reach.",
    input: { against: arg('The commit to compare with (a hash, branch or tag)') },
    args: ({ against }) => ['design', 'diff', '--against', String(against)],
    readOnly: true,
  },
  prototype_snapshot: {
    description:
      '`ape prototype snapshot [--scene <key>] --json`: screenshot the scenes in each theme and run the checks (readable text, t(), cut-off text, touch targets); the scenes you touched while you work, one full snapshot when the change is done, for review. Needs ape dev running.',
    input: {
      scene: z
        .union([
          arg('A scene key or pattern like design-*'),
          z.array(arg('A scene key or pattern')).min(1),
        ])
        .optional(),
    },
    args: ({ scene }) => [
      'prototype',
      'snapshot',
      ...(Array.isArray(scene) ? scene : scene === undefined ? [] : [scene]).flatMap((pattern) => [
        '--scene',
        String(pattern),
      ]),
    ],
    readOnly: false,
  },
  prototype_data: {
    description: t('prototype.mcpData'),
    input: { change: arg(t('prototype.dataInput')).optional() },
    args: ({ change }) => ['prototype', 'data', ...opt('--change', change)],
    readOnly: true,
  },
  prototype_version: {
    description: t('prototype.mcpVersion'),
    input: {
      change: arg(t('prototype.changeInput')),
      why: z
        .string()
        .trim()
        .min(1)
        .regex(/^[^\r\n]+$/),
    },
    args: ({ change, why }) => ['prototype', 'version', String(change), '--why', String(why)],
    readOnly: false,
  },
  prototype_versions: {
    description: t('prototype.mcpVersions'),
    input: { change: arg(t('prototype.changeInput')).optional() },
    args: ({ change }) => ['prototype', 'versions', ...(change ? [String(change)] : [])],
    readOnly: true,
  },
  prototype_compare: {
    description: t('prototype.mcpCompare'),
    input: {
      change: arg(t('prototype.changeInput')),
      a: z.number().int().positive(),
      b: z.number().int().positive().optional(),
    },
    args: ({ change, a, b }) => [
      'prototype',
      'compare',
      String(change),
      String(a),
      ...(b === undefined ? [] : [String(b)]),
    ],
    readOnly: true,
  },
  services_list: {
    description:
      '`ape services --json`: every process the product runs (Node processes and containers) with its size and count, and the totals per environment.',
    input: {},
    args: () => ['services'],
    readOnly: true,
  },
  server_deploy: {
    description:
      "`ape deploy <destination> --json`: ship the product to a server ape server setup prepared (a backup, migrations, restart, health, the previous image again when it fails). It reaches the product's users: only when the person asked for this deploy to this server.",
    input: { destination: arg('The SSH destination, e.g. deploy@shop.example.com') },
    args: ({ destination }) => ['deploy', String(destination)],
    readOnly: false,
    destructive: true,
  },
};
