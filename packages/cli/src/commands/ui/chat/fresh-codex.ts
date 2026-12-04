// One fresh, read-only Codex turn (S3d): `codex exec` in a new, unsaved session (`--ephemeral`, never
// `resume`), the user's config and execpolicy rules left out (their MCP servers and allow rules could
// widen the turn; the sign-in in CODEX_HOME still holds), never asking, in Codex's own read-only
// sandbox (`-s read-only`: no writes and no network for any command). Codex refuses a sandbox mode
// override beside a permission profile one, and the sandbox mode wins over a profile in config, so the product's deny-read profile does not apply: secret files in
// the folder are readable to the turn (docs/WORKBENCH.md). Web search and the product's MCP server
// are off, and a product whose Codex settings could widen the turn gets none (codexWidens).
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { AgentEffort, AgentId } from '@buffcore/contracts/workbench';
import { AGENT_DEFS } from './defs.ts';
import { codexElevated } from './find.ts';
import { turnOverrides } from './turn-overrides.ts';

/** The agents with a fresh read-only turn. OpenCode has none yet (see docs/PROTOTYPE.md). */
export const FRESH_AGENTS = ['claude', 'codex'] as const;
export type FreshAgent = (typeof FRESH_AGENTS)[number];
export const freshAgent = (id: AgentId | string): id is FreshAgent =>
  (FRESH_AGENTS as readonly string[]).includes(id);
/**
 * Why the agent takes no fresh read-only turn in this folder, or undefined: an agent with none
 * (`agent`), Codex whose project settings could widen it (`agent`, codexWidens), or Codex on Windows
 * without its elevated sandbox, the studio's own readiness check (`codex-sandbox`).
 */
export function freshUnready(
  id: AgentId | string,
  folder: string,
): 'agent' | 'codex-sandbox' | undefined {
  if (!freshAgent(id)) return 'agent';
  if (id !== 'codex') return;
  if (process.platform === 'win32' && !codexElevated()) return 'codex-sandbox';
  if (codexWidens(folder)) return 'agent';
}
/** The agent takes a fresh read-only turn in this folder. */
export const freshReady = (id: AgentId | string, folder: string): id is FreshAgent =>
  !freshUnready(id, folder);

/** A building turn's own variables, by prefix: never handed to a fresh turn's process. */
const SESSION_PREFIXES = ['CODEX_', 'CLAUDE_CODE_', 'CLAUDECODE'];
/**
 * What a fresh turn still needs of them: where Codex keeps its sign-in, the sign-in a person set
 * for Claude Code, and the certificate authorities a company network adds.
 */
export const FRESH_ALLOWED = [
  'CODEX_HOME',
  'CODEX_CA_CERTIFICATE',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_CLIENT_CERT',
  'CLAUDE_CODE_CLIENT_KEY',
];

/** The environment without the building turn's session; HOME and the rest pass. */
export const freshEnvironment = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv =>
  Object.fromEntries(
    Object.entries(env).filter(([key]) => {
      const name = key.toUpperCase();
      if (FRESH_ALLOWED.includes(name)) return true;
      return !SESSION_PREFIXES.some((prefix) => name.startsWith(prefix));
    }),
  );

/**
 * Why the product's own Codex settings could widen a fresh turn, or undefined. `-s read-only` beats
 * any sandbox or permission profile in them, but an MCP server runs outside Codex's sandbox and a
 * hook runs a command of its own: a `.codex/config.toml` from the folder up with anything beyond
 * the profile (`default_permissions`, `[permissions.*]`) and the studio's own `[mcp_servers.ape]`
 * (turned off for the turn), or a `.codex/hooks.json`, up to the repository's root, gives no fresh
 * Codex turn.
 */
export function codexWidens(folder: string): string | undefined {
  // Long, real paths on both sides: a short Windows name (ALPHAO~1) must still meet the home.
  const real = (path: string) => {
    try {
      return realpathSync.native(path);
    } catch {
      return resolve(path);
    }
  };
  for (const dir of projectDirs(real(folder), real(homedir()))) {
    const config = join(dir, '.codex', 'config.toml');
    // A skill may declare an MCP server Codex would start: a repository with skills gets no turn.
    if (existsSync(join(dir, '.agents', 'skills'))) return join(dir, '.agents', 'skills');
    for (const extra of ['hooks.json', 'agents'])
      if (existsSync(join(dir, '.codex', extra))) return join(dir, '.codex', extra);
    if (existsSync(config)) {
      let text: string;
      try {
        text = readFileSync(config, 'utf8');
      } catch {
        return config;
      }
      // A multi-line string could hide a table or a setting from this reading.
      if (/"""|'''/.test(text)) return config;
      let table = '';
      for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line || line.startsWith('#')) continue;
        const header = /^\[\[?\s*([^\]]+?)\s*\]\]?\s*(?:#.*)?$/.exec(line);
        if (header) {
          table = (header[1] as string).replaceAll('"', '');
          if (!/^permissions\.|^mcp_servers\.ape$/.test(table)) return config;
          continue;
        }
        if (!table && !/^default_permissions\s*=/.test(line)) return config;
        if (table === 'mcp_servers.ape' && !/^(command|args)\s*=/.test(line)) return config;
      }
    }
  }
}

/**
 * The folders whose `.codex` Codex reads as the project's: from the folder up to the repository's
 * root, or the folder alone outside a repository. Never the home, whose `.codex` is the user's own,
 * which --ignore-user-config leaves out.
 */
function projectDirs(folder: string, home: string): string[] {
  const dirs: string[] = [];
  for (let dir = folder; ; dir = dirname(dir)) {
    if (dir.toLowerCase() === home.toLowerCase()) break;
    dirs.push(dir);
    if (existsSync(join(dir, '.git'))) return dirs;
    if (dirname(dir) === dir) break;
  }
  return folder.toLowerCase() === home.toLowerCase() ? [] : [folder];
}

/** Codex features that reach beyond its sandbox: apps, plugins, hooks, browsers, the computer. */
const OFF_FEATURES = [
  'apps',
  'plugins',
  'hooks',
  'browser_use',
  'browser_use_external',
  'computer_use',
  'in_app_browser',
  'remote_plugin',
  'skill_mcp_dependency_install',
];

/** Codex's own sandbox: every command reads only, with no network. */
const SANDBOX = ['-s', 'read-only'];

export interface CodexFreshLaunch {
  folder: string;
  model?: string;
  effort?: AgentEffort;
}

/**
 * The read-only arguments for one fresh Codex turn; the prompt goes in on stdin. No trust for the
 * folder, so a project setting Codex would load only for a trusted folder stays out too.
 */
export function freshCodexArgs(launch: CodexFreshLaunch): string[] {
  const turn = AGENT_DEFS.find((def) => def.id === 'codex')?.turn;
  if (!turn) throw new Error('codex has no headless turn');
  const settings = [
    'approval_policy="never"',
    // On Windows only Codex's elevated sandbox, which the studio checks is set up, holds the turn.
    ...(process.platform === 'win32'
      ? ['allow_login_shell=false', 'windows.sandbox="elevated"']
      : []),
    'mcp_servers.ape.enabled=false',
    'web_search="disabled"',
  ];
  return [
    'exec',
    '--ephemeral',
    '--ignore-user-config',
    '--ignore-rules',
    ...SANDBOX,
    // What reaches beyond the sandbox is off for the turn (names as `codex features list` shows).
    ...OFF_FEATURES.flatMap((feature) => ['--disable', feature]),
    ...settings.flatMap((value) => ['-c', value]),
    ...turnOverrides('codex', { model: launch.model, effort: launch.effort }).args,
    '--json',
    ...turn.stdin,
  ];
}
