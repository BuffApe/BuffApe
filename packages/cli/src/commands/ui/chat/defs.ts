import { AGENT_TABLE, type AgentId, type AgentTableRow } from '@buffcore/contracts/workbench';

export interface AgentDef {
  id: AgentId;
  bin: string;
  version: readonly string[];
  status: readonly string[] | null;
  minimum: string | null;
  headless: boolean;
  /** Run over ACP through the bridge (`acp/bridge.ts`), from its table row. */
  acp?: boolean;
  /** The systems it runs on, when not all three. */
  os?: readonly NodeJS.Platform[];
  turn?: {
    start: readonly string[];
    resume: readonly string[];
    stdin: readonly string[];
    images?: 'stream-json' | '--image' | '--file';
    model?: '--model' | '-m';
    effort?: '--effort' | '-c';
  };
}

export interface ChatImage {
  path: string;
  type: 'image/png' | 'image/jpeg' | 'image/webp';
}

// Conservative supported baselines, not the first release of each streaming format.
// Claude's auth commands arrived in 2.1.41:
// https://github.com/anthropics/claude-code/releases/tag/v2.1.41
// Status output is discarded; only its exit code is used.
const DIRECT_DEFS: readonly AgentDef[] = [
  {
    id: 'claude',
    bin: 'claude',
    version: ['--version'],
    status: ['auth', 'status'],
    minimum: '2.1.41',
    headless: true,
    turn: {
      start: ['-p', '--output-format', 'stream-json', '--verbose', '--strict-mcp-config'],
      resume: [
        '-p',
        '--output-format',
        'stream-json',
        '--verbose',
        '--strict-mcp-config',
        '--resume',
      ],
      // Plain stdin makes the CLI give up after 3 s, and the text is written once the turn is recorded.
      stdin: ['--input-format', 'stream-json'],
      images: 'stream-json',
      model: '--model',
      effort: '--effort',
    },
  },
  {
    id: 'codex',
    bin: 'codex',
    version: ['--version'],
    status: ['login', 'status'],
    minimum: '0.50.0',
    headless: true,
    // Keep default_permissions: legacy sandbox flags discard the product's deny-read profile.
    turn: {
      start: [
        'exec',
        '--ignore-rules',
        '-c',
        'approval_policy="never"',
        '-c',
        'mcp_servers.ape.enabled=false',
        '--json',
      ],
      resume: [
        'exec',
        '--ignore-rules',
        '-c',
        'approval_policy="never"',
        '-c',
        'mcp_servers.ape.enabled=false',
        'resume',
        '--json',
      ],
      stdin: ['-'],
      images: '--image',
      model: '-m',
      effort: '-c',
    },
  },
  // OpenCode has no status command whose exit code proves sign-in. A successful version is ready.
  {
    id: 'opencode',
    bin: 'opencode',
    version: ['--version'],
    status: null,
    minimum: '1.0.0',
    headless: true,
    turn: {
      start: ['run', '--format', 'json'],
      resume: ['run', '--format', 'json', '--session'],
      stdin: [],
      images: '--file',
    },
  },
];

/** An ACP row's definition: its command and minimum, the `--version` probe, no status probe. */
const acpDef = (row: AgentTableRow): AgentDef => ({
  id: row.id as AgentId,
  bin: row.bin,
  version: ['--version'],
  status: null,
  minimum: row.minimum,
  headless: true,
  acp: true,
  ...(row.os ? { os: row.os } : {}),
});

/**
 * All twenty: the three direct agents first, in their own order as before (their tests and the
 * default's fallback read it), then every ACP row in the table's order.
 */
export const AGENT_DEFS: readonly AgentDef[] = [
  ...DIRECT_DEFS,
  ...(AGENT_TABLE as readonly AgentTableRow[]).filter((row) => row.path === 'acp').map(acpDef),
];

export const isAcpAgent = (id: string): boolean =>
  AGENT_DEFS.some((def) => def.id === id && def.acp === true);
