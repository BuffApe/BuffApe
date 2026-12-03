/**
 * The studio's PreToolUse hook, installed for each Claude turn through `--settings`: it reads the
 * call from stdin and answers with Claude Code's hook output. Run by plain Node, as
 * `node limits-hook.ts <work> <level>`; the decision is `hookAnswer` in limits.ts. Anything unexpected
 * refuses the call (exit 2, the reason on stderr): an exit 1 would let it run.
 */
import { readFileSync } from 'node:fs';

try {
  const { hookAnswer } = await import('./limits.ts');
  const answer = hookAnswer(readFileSync(0, 'utf8'), process.argv[2] ?? '', process.argv[3] ?? '');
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
