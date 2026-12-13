/**
 * The studio's PreToolUse hook, installed for each Claude turn through `--settings`: it reads the
 * call from stdin and answers with Claude Code's hook output. Run by plain Node, as
 * `node limits-hook.ts <work> <level> <asks|never> [<product root>]` (`never`: Never ask, Skip
 * permission prompts, at any level); the decision is `hookAnswer` in limits.ts. Anything unexpected refuses the call (exit 2,
 * the reason on stderr): an exit 1 would let it run.
 */
import { readFileSync } from 'node:fs';

try {
  const { hookAnswer } = await import('./limits.ts');
  const [work = '', level = '', asking = '', root = ''] = process.argv.slice(2);
  const answer = hookAnswer(readFileSync(0, 'utf8'), work, level, root, asking === 'never');
  if (answer)
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: answer.decision,
          ...(answer.reason ? { permissionDecisionReason: answer.reason } : {}),
        },
      }),
    );
} catch {
  let reason = '';
  try {
    reason = (await import('./limits.ts')).limitText('limits.unreadable');
  } catch {
    reason = (await import('./limits.en.ts').catch(() => undefined))?.en['limits.unreadable'] ?? '';
  }
  process.stderr.write(reason);
  process.exitCode = 2;
}
