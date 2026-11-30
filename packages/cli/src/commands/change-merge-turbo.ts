// Which turbo tasks failed, only as turbo itself says it: no task is ever guessed.
import { pathText } from './ui/chat/detail.ts';

const MOST = 20;
const TASK = /^(?:\/\/|(?:@[\w.~-]+\/)?[\w.~-]+)#[\w:.-]+$/;
const SUMMARY = /^\s*Tasks:\s+\d+ successful, \d+ total\s*$/;
const FAILED = /^\s*Failed:\s+(\S.*)$/;
/** `package#task:  ERROR  command (folder) pnpm run task exited (1)`, as turbo 2 words it. */
const EXITED = /^\s*(?:ERROR\s+)?([^\s#]+#[^\s#]+?):\s+(?:ERROR\s+)?command \(.*exited \(\d+\)\s*$/;

const names = (found: string[]) =>
  [...new Set(found.map((name) => name.trim()))]
    .filter((name) => name.length <= 200 && TASK.test(name) && pathText(name) === name)
    .slice(0, MOST);

/**
 * The failed `package#task` names of one check's output (already redacted). The last run's summary
 * (`Tasks:`, then `Failed:`) answers; only a run cut short before it is read from turbo's own
 * failure lines. A `package:task:` prefix alone says nothing: passing tasks print it too.
 */
export function turboTasks(output: string): string[] {
  const lines = output.split('\n').map((line) => (line.length > 4000 ? '' : line));
  const summary = lines.findLastIndex((line) => SUMMARY.test(line));
  if (summary !== -1) {
    const [failed] = lines
      .slice(summary + 1, summary + 5)
      .flatMap((line) => FAILED.exec(line)?.[1] ?? []);
    return names(failed?.split(',') ?? []);
  }
  return names(lines.flatMap((line) => EXITED.exec(line)?.[1] ?? []));
}
