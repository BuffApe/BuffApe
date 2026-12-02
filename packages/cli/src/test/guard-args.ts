import { PROMPT_TOOL, SECRET_READS } from '../commands/ui/chat/claude-permissions.ts';
import { PLANNING_LIMITS } from '../commands/ui/chat/planning-limits.ts';

const GUARD_FLAGS = new Set(['--mcp-config', '--permission-prompt-tool']);
const added = new Set([PROMPT_TOOL, ...SECRET_READS, ...PLANNING_LIMITS]);

/**
 * A launch's arguments without what its guard adds (the limits hook's settings file, the
 * permission tool and its MCP config, the secret-folder denies, planning's limit denies), so a test can compare the rest
 * with `buildArgs` exactly. The guard itself is proved in ui-chat-permission-levels.test.ts.
 */
export function withoutGuard(args: readonly string[]): string[] {
  const kept: string[] = [];
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] as string;
    const value = args[index + 1] ?? '';
    if (GUARD_FLAGS.has(arg) || (arg === '--settings' && value.endsWith('settings.json'))) index++;
    else if (!added.has(arg)) kept.push(arg);
  }
  return kept;
}
