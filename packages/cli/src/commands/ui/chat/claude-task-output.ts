import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AgentTurn, Start } from '../runner.ts';

/** Claude places shell output under its project temp directory, then <session>/tasks/<id>.output. */
export const isClaudeTaskOutput = (path: string | undefined) =>
  /(?:^|[/\\])claude(?:-\d*)?[/\\][^/\\]+[/\\][^/\\]+[/\\]tasks[/\\][\w-]+\.output$/.test(
    path ?? '',
  );

function turnLogFolder(): string | undefined {
  try {
    return mkdtempSync(join(realpathSync.native(tmpdir()), 'ape-claude-'));
  } catch {
    // Checks can still run in the foreground if a private output directory is unavailable.
  }
}

/** Claude already reads its project temp directory. Give each launch a fresh one. */
export function startWithClaudeTaskOutput(
  start: Start,
  spec: Parameters<Start>[0],
  folder: string,
  turn: AgentTurn,
): ReturnType<Start> {
  const path = turnLogFolder();
  if (!path) return start(spec, folder, turn);
  const clean = () => {
    try {
      if (realpathSync.native(path) === path) rmSync(path, { recursive: true, force: true });
    } catch {
      // Windows may still have an output file open. Leave it in this launch's temp directory.
    }
  };
  try {
    const child = start({ ...spec, env: { ...spec.env, CLAUDE_CODE_TMPDIR: path } }, folder, turn);
    child.once('close', clean);
    return child;
  } catch (error) {
    clean();
    throw error;
  }
}
