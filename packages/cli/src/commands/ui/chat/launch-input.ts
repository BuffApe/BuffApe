import type { Chat } from '@buffcore/contracts/workbench';
import { migrationTurnEnv } from '../../migrate-create-protocol.ts';
import type { AgentTurn, Start } from '../runner.ts';
import { stdinInput } from './attachments.ts';
import { startWithClaudeTaskOutput } from './claude-task-output.ts';
import { codexExampleEnv, copyCodexExamples } from './codex-examples.ts';
import { AGENT_DEFS } from './defs.ts';
import { scrubLaunchIds } from './launch-ids.ts';
import type { TurnMigrations } from './migration-turn.ts';
import { inTree } from './permissions.ts';
import { buildEnv, chatError, composePrompt, t } from './prompt.ts';
import { message } from './store.ts';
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
    return child;
  } catch (error) {
    grant?.close();
    examples?.close();
    throw error;
  }
}

/** Resolve flags, the start record and stdin from the same per-launch settings. */
export function launchInput(run: Active, root: string, context: string) {
  const adapter = adapterFor(run.chat.agent);
  if (!adapter) throw chatError('chat.unavailable', { agent: run.chat.agent });
  const def = AGENT_DEFS.find((def) => def.id === adapter.id);
  if (run.images.length && !def?.turn?.images)
    message(run.chat, 'system', t('chat.imagesUnavailable', { agent: adapter.id }));
  const examples =
    adapter.id === 'codex' && inTree(run.chat.work) ? copyCodexExamples(root) : undefined;
  try {
    const args = turnArgs(run, root, adapter, examples?.folder);
    const input = stdinInput(
      adapter.id,
      scrubLaunchIds(context) +
        (run.selection?.instructions ?? '') +
        composePrompt(run.chat, root, run.retryNotice ? run.accepted : undefined),
      run.images,
    );
    let env = buildEnv(adapter.id, {
      work: run.chat.work,
      page: run.chat.page,
      change: run.chat.change,
      root,
      folder: run.tree,
      contained: run.contained,
    });
    if (examples) env = { ...env, ...codexExampleEnv(run.tree, examples.folder) };
    return {
      adapter,
      input,
      examples,
      spec: {
        program: 'pnpm' as const,
        args: ['exec', def?.bin as string, ...args],
        json: true,
        ...(env ? { env } : {}),
      },
    };
  } catch (error) {
    examples?.close();
    throw error;
  }
}
