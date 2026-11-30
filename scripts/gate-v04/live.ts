// The gate's live step: one live OpenAI call and one live Claude Agent SDK run, by the live checks
// that already exist (scripts/live-ai/openai.ts; the modules' scripts/live-ai/claude-agent.ts).
// Only with APE_ALLOW_LIVE_AI=1 and the key each needs; otherwise it says what it skipped.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import type { Result } from './result.ts';

/** Whether a key is set, in the environment or the playground's .env (its value is never read out). */
function hasKey(root: string, name: string): boolean {
  if (process.env[name]) return true;
  const file = join(root, 'apps', 'playground', '.env');
  return existsSync(file) && Boolean(parseEnv(readFileSync(file, 'utf8'))[name]);
}

const CHECKS = [
  { name: 'openai', key: 'OPENAI_API_KEY', args: ['exec', 'tsx', 'scripts/live-ai/openai.ts'] },
  {
    name: 'claude-agent',
    key: 'ANTHROPIC_API_KEY',
    args: ['--filter', '@buffcore/modules', 'exec', 'tsx', 'scripts/live-ai/claude-agent.ts'],
  },
];

export function live(root: string): Result {
  if (process.env.APE_ALLOW_LIVE_AI !== '1') {
    return { measured: {}, failed: [], skipped: 'APE_ALLOW_LIVE_AI=1 is not set' };
  }
  const r: Result = { measured: {}, failed: [] };
  const missing: string[] = [];
  for (const c of CHECKS) {
    if (!hasKey(root, c.key)) {
      missing.push(`${c.name} (no ${c.key})`);
      continue;
    }
    const started = Date.now();
    const ran = spawnSync('pnpm', c.args, { cwd: root, encoding: 'utf8', shell: true });
    const said = `${ran.stdout ?? ''}${ran.stderr ?? ''}`.trim().split('\n').slice(-6).join('\n');
    r.measured[c.name] = { exit: ran.status, seconds: (Date.now() - started) / 1000, said };
    if (ran.status !== 0) r.failed.push(`the ${c.name} live check failed`);
  }
  if (missing.length > 0) r.skipped = `skipped ${missing.join(', ')}`;
  return r;
}
