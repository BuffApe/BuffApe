import type { Chat } from '@buffcore/contracts/workbench';
import { agentName } from '../../agent-names.ts';
import { effectiveLevel, effectiveNeverAsk } from '../../agents-file.ts';
import { migrationTurnEnv } from '../../migrate-create-protocol.ts';
import type { AgentTurn, Start } from '../runner.ts';
import { acpLaunchInput } from './acp-input.ts';
import { stdinInput } from './attachments.ts';
import { startWithClaudeTaskOutput } from './claude-task-output.ts';
import { codexExampleEnv, copyCodexExamples } from './codex-examples.ts';
import { AGENT_DEFS } from './defs.ts';
import { teachForYou } from './for-you-lines.ts';
import { scrubLaunchIds } from './launch-ids.ts';
import type { TurnMigrations } from './migration-turn.ts';
import { inTree } from './permissions.ts';
import { buildEnv, chatError, composePrompt, t } from './prompt.ts';
import { message } from './store.ts';
import { openTurnGuard, type TurnGuard } from './turn-guard.ts';
import { adapterFor, turnArgs } from './turn-input.ts';
import { type Active, turnContext } from './turn-state.ts';
import { writesInChange } from './worktree.ts';

export function startAgentTurn(
  start: Start,
  spec: Parameters<Start>[0],
  folder: string,
  turn: AgentTurn,
  work: Chat['work'],
): ReturnType<Start> {
  return turn.agent === 'claude' && inTree(work)
    ? startWithClaudeTaskOutput(start, spec, folder, turn)
    : start(spec, folder, turn);
}

export function startCodingTurn(
  start: Start,
  spec: Parameters<Start>[0],
  run: Active,
  migrations?: TurnMigrations,
  examples?: ReturnType<typeof copyCodexExamples>,
  guard?: TurnGuard,
) {
  let grant: ReturnType<TurnMigrations['launch']>;
  try {
    grant = writesInChange(run.chat)
      ? migrations?.launch(run.chat.change, run.tree, () => !run.stopped)
      : undefined;
    if (grant) spec = { ...spec, env: { ...spec.env, [migrationTurnEnv]: grant.proof } };
    const child = startAgentTurn(start, spec, run.tree, turnContext(run), run.chat.work);
    if (grant) for (const event of ['error', 'exit', 'close']) child.once(event, grant.close);
    if (examples) child.once('close', examples.close);
    if (guard) for (const event of ['error', 'close']) child.once(event, guard.close);
    return child;
  } catch (error) {
    run.acp?.close();
    grant?.close();
    examples?.close();
    guard?.close();
    throw error;
  }
}

/** Resolve flags, the start record and stdin from the same per-launch settings. */
export function launchInput(run: Active, root: string, context: string, save: () => void) {
  if (run.acp) return acpLaunchInput(run, root, context);
  const adapter = adapterFor(run.chat.agent);
  if (!adapter) throw chatError('chat.unavailable', { agent: agentName(run.chat.agent) });
  const def = AGENT_DEFS.find((def) => def.id === adapter.id);
  if (run.images.length && !def?.turn?.images)
    message(run.chat, 'system', t('chat.imagesUnavailable', { agent: agentName(adapter.id) }));
  const examples =
    adapter.id === 'codex' && inTree(run.chat.work) ? copyCodexExamples(root) : undefined;
  let guard: TurnGuard | undefined;
  try {
    guard = adapter.id === 'claude' ? openTurnGuard(run, root, save) : undefined;
    // One read of the level serves the arguments and the settings alike.
    const level = guard?.level ?? effectiveLevel(root);
    const neverAsk = guard?.neverAsk ?? effectiveNeverAsk(root);
    const args = turnArgs(run, root, adapter, examples?.folder, guard, level, neverAsk);
    const input = stdinInput(
      adapter.id,
      scrubLaunchIds(context) +
        (run.selection?.instructions ?? '') +
        // Only Autopilot lets the agent choose for the person; it lists what it chose.
        teachForYou(run.selection, level, run.chat.work) +
        composePrompt(run.chat, root, run.retryNotice ? run.accepted : undefined, run.locale),
      run.images,
    );
    let env = buildEnv(adapter.id, {
      work: run.chat.work,
      page: run.chat.page,
      change: run.chat.change,
      root,
      folder: run.tree,
      contained: run.contained,
      level,
      neverAsk,
    });
    if (examples) env = { ...env, ...codexExampleEnv(run.tree, examples.folder) };
    return {
      adapter,
      input,
      examples,
      guard,
      spec: {
        program: 'pnpm' as const,
        args: ['exec', def?.bin as string, ...args],
        json: true,
        ...(env ? { env } : {}),
      },
    };
  } catch (error) {
    examples?.close();
    guard?.close();
    throw error;
  }
}
