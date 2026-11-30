import type { AgentId } from '@buffcore/contracts/workbench';

export interface AgentDef {
  id: AgentId;
  bin: string;
  version: readonly string[];
  status: readonly string[] | null;
  minimum: string | null;
  headless: boolean;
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
export const AGENT_DEFS: readonly AgentDef[] = [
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
  {
    id: 'antigravity',
    bin: 'antigravity',
    version: ['--version'],
    status: null,
    minimum: null,
    headless: false,
  },
  {
    id: 'cursor',
    bin: 'cursor',
    version: ['--version'],
    status: null,
    minimum: null,
    headless: false,
  },
  { id: 'muse', bin: 'muse', version: ['--version'], status: null, minimum: null, headless: false },
  { id: 'grok', bin: 'grok', version: ['--version'], status: null, minimum: null, headless: false },
];
