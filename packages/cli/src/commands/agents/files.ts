// What `ape agents write` writes from the list, each file a pure function of it (and, for the two
// settings files agents share with people, of the file's other keys, which stay as they are).
import type { AgentLimits } from '@buffcore/config';
import { claudeAsk, codexRules, openCodeBash } from './ask.ts';
import { CONTAINER_DIR, composeFile, dockerfile, proxyFile, writtenBy } from './container.ts';
import { claudeRule, codexGlob, keeps, openCodeWildcard } from './patterns.ts';

/** What the files depend on besides the list. */
export interface Repository {
  /** `buffcore.config.ts` from the repository's root, e.g. `apps/playground/buffcore.config.ts`. */
  config: string;
  /** pnpm's version, from the root `package.json`'s `packageManager`. */
  pnpm: string;
  /** A file's text as it is now, from the repository's root; undefined when there is none. */
  read: (path: string) => string | undefined;
}

export const CLAUDE_SETTINGS = '.claude/settings.json';
export const OPENCODE_SETTINGS = 'opencode.json';
export const CODEX_SETTINGS = '.codex/config.toml';
/** Codex's execpolicy rules: the commands it asks about (`ask.ts`). */
export const CODEX_RULES = '.codex/rules/ape.rules';
export const CODEX_EXAMPLE_RULES = '# Ape test example rules: ';
export const CODE_OWNERS = '.github/CODEOWNERS';
/**
 * Claude Code's MCP servers (`ape mcp`), which ape gives the other agents too. GitHub Copilot CLI
 * reads this file as it is (`mcpServers`, `command` and `args`; its `tools` default to all).
 */
export const MCP_SERVERS = '.mcp.json';
/** Gemini CLI's project settings: `mcpServers`, its other keys kept. */
export const GEMINI_SETTINGS = '.gemini/settings.json';
/** Antigravity's workspace MCP servers (`mcpServers`; antigravity.google/docs/mcp). */
export const ANTIGRAVITY_MCP = '.agents/mcp_config.json';
/** Cursor's project MCP servers (`mcpServers`, each `type: "stdio"`; Cursor's MCP docs). */
export const CURSOR_MCP = '.cursor/mcp.json';
/** Kiro's workspace MCP servers (`mcpServers`; kiro.dev/docs/mcp/configuration). */
export const KIRO_MCP = '.kiro/settings/mcp.json';
/** The agents' own MCP files that hold `mcpServers` in .mcp.json's shape, as each one reads it. */
const MCP_FILES = [GEMINI_SETTINGS, ANTIGRAVITY_MCP, CURSOR_MCP, KIRO_MCP];

type Server = { command: string; args?: string[] };

function mcpServers(repo: Repository): Record<string, Server> {
  const text = repo.read(MCP_SERVERS);
  return text
    ? ((JSON.parse(text) as { mcpServers?: Record<string, Server> }).mcpServers ?? {})
    : {};
}

/** Every path ape writes, from the repository's root: a person approves a change to any of them. */
export const WRITTEN = [
  CLAUDE_SETTINGS,
  OPENCODE_SETTINGS,
  CODEX_SETTINGS,
  CODEX_RULES,
  ...MCP_FILES,
  CODE_OWNERS,
  `${CONTAINER_DIR}/compose.yml`,
  `${CONTAINER_DIR}/Dockerfile`,
  `${CONTAINER_DIR}/proxy.mjs`,
];

/** What a person approves at merge: the list's paths, the list itself and what ape writes from it. */
export const protectedPaths = (list: AgentLimits, config: string) => [
  ...list.protected,
  ...[config, ...WRITTEN].map((path) => `/${path}`),
];

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** JSON as Biome prints it: two spaces, objects open, an array of values on one line when it fits. */
export function printJson(value: Json, indent = '', taken = 0): string {
  const inner = `${indent}  `;
  if (Array.isArray(value)) {
    const flat = `[${value.map((v) => JSON.stringify(v)).join(', ')}]`;
    if (
      value.every((v) => typeof v !== 'object' || v === null) &&
      indent.length + taken + flat.length <= 100
    )
      return flat;
    return `[\n${value.map((v) => inner + printJson(v, inner)).join(',\n')}\n${indent}]`;
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).map(([k, v]) => {
      const key = `${JSON.stringify(k)}: `;
      return `${inner}${key}${printJson(v, inner, key.length + 1)}`;
    });
    return entries.length ? `{\n${entries.join(',\n')}\n${indent}}` : '{}';
  }
  return JSON.stringify(value);
}

/** The settings file with one key set (the others kept), printed as Biome prints it. */
function withKey(text: string | undefined, path: string[], value: Json, start: Json = {}): string {
  const json = (text ? JSON.parse(text) : start) as { [key: string]: Json };
  let at = json;
  for (const key of path.slice(0, -1)) {
    if (!at[key] || typeof at[key] !== 'object' || Array.isArray(at[key])) at[key] = {};
    at = at[key] as { [key: string]: Json };
  }
  at[path.at(-1) as string] = value;
  return `${printJson(json)}\n`;
}

function codexServers(servers: Record<string, Server>): string {
  return Object.entries(servers)
    .map(([name, { command, args = [] }]) => {
      const list = args.map((a) => JSON.stringify(a)).join(', ');
      return `
[mcp_servers.${/^[\w-]+$/.test(name) ? name : JSON.stringify(name)}]
command = ${JSON.stringify(command)}
args = [${list}]
`;
    })
    .join('');
}

function codexSettings(hidden: readonly string[], servers: Record<string, Server>): string {
  const globs = new Set(hidden.map(codexGlob));
  globs.delete(null);
  // NTFS grants access to the file and all its streams together. The studio copies Git blobs.
  const exampleRules = hidden.filter((rule) => rule === '!.env.example' || rule === '!*.example');
  if (exampleRules.includes('!.env.example')) globs.add('**/.env.example');
  if (exampleRules.includes('!*.example')) globs.add('**/*.example');
  const examples = exampleRules.length ? `${CODEX_EXAMPLE_RULES}${JSON.stringify(hidden)}\n` : '';
  return `${writtenBy("Codex's limits in this repository")}
${examples}default_permissions = "ape"

[permissions.ape]
extends = ":workspace"
description = "The workspace, without what buffcore.config.ts hides"

[permissions.ape.filesystem.":workspace_roots"]
${[...globs].map((g) => `${JSON.stringify(g)} = "deny"`).join('\n')}
${codexServers(servers)}`;
}

/** `.mcp.json`'s servers in each agent's own MCP file, the file's other keys kept. */
function mcpFiles(repo: Repository, servers: Record<string, Server>): Record<string, string> {
  const files: Record<string, string> = {};
  for (const path of MCP_FILES) {
    const local: Json = {};
    for (const [name, { command, args = [] }] of Object.entries(servers))
      local[name] = path === CURSOR_MCP ? { type: 'stdio', command, args } : { command, args };
    files[path] = withKey(repo.read(path), ['mcpServers'], local);
  }
  return files;
}

function codeOwners(list: AgentLimits, config: string): string {
  const owners = list.owners.join(' ');
  const none = owners ? '' : '# No owners yet: name them in the agents list (owners).\n';
  return `${writtenBy('Who approves a change to these paths at merge')}
${none}# A git host enforces it once its branch protection requires the code owners' review; until then,
# the pre-merge-commit hook (ape agents held) holds the merge for a person.
${protectedPaths(list, config)
  .map((p) => (owners ? `${p} ${owners}` : p))
  .join('\n')}
`;
}

/** Claude Code's settings: the list's deny rules, and the ask rules after the person's own asks. */
function claudeSettings(text: string | undefined, hidden: readonly string[]): string {
  const own = text ? JSON.parse(text)?.permissions?.ask : undefined;
  const asks = claudeAsk();
  const kept = Array.isArray(own)
    ? own.filter((r) => typeof r === 'string' && !asks.includes(r))
    : [];
  const denied = withKey(text, ['permissions', 'deny'], hidden.map(claudeRule));
  return withKey(denied, ['permissions', 'ask'], [...kept, ...asks]);
}

/** Every file ape writes from the list, by its path from the repository's root. */
export function agentFiles(list: AgentLimits, repo: Repository): Record<string, string> {
  const openCode: Json = { '*': 'allow' };
  for (const p of list.hidden) openCode[openCodeWildcard(p)] = keeps(p) ? 'allow' : 'deny';
  const servers = mcpServers(repo);
  const openCodeText = repo.read(OPENCODE_SETTINGS);
  const bash = openCodeText ? JSON.parse(openCodeText)?.permission?.bash : undefined;
  let openCodeFile = withKey(openCodeText, ['permission', 'read'], openCode, {
    $schema: 'https://opencode.ai/config.json',
  });
  openCodeFile = withKey(openCodeFile, ['permission', 'bash'], openCodeBash(bash));
  if (Object.keys(servers).length) {
    const local: Json = {};
    for (const [name, { command, args = [] }] of Object.entries(servers))
      local[name] = { type: 'local', command: [command, ...args] };
    openCodeFile = withKey(openCodeFile, ['mcp'], local);
  }
  return {
    [CLAUDE_SETTINGS]: claudeSettings(repo.read(CLAUDE_SETTINGS), list.hidden),
    [OPENCODE_SETTINGS]: openCodeFile,
    [CODEX_SETTINGS]: codexSettings(list.hidden, servers),
    [CODEX_RULES]: codexRules(writtenBy('What Codex asks before running')),
    ...mcpFiles(repo, servers),
    [CODE_OWNERS]: codeOwners(list, repo.config),
    [`${CONTAINER_DIR}/compose.yml`]: composeFile(),
    [`${CONTAINER_DIR}/Dockerfile`]: dockerfile(repo.pnpm),
    [`${CONTAINER_DIR}/proxy.mjs`]: proxyFile(),
  };
}
