import type { ChildProcess } from 'node:child_process';
import type { stopTree } from '../runner.ts';
import { stopChild } from './agent-process.ts';
import type { Active } from './turn-state.ts';

/** Stop every reserved turn, including installs and children still closing. */
export function stopActiveTurns(
  runs: Iterable<Active>,
  kill: typeof stopTree,
  retry: (run: Active) => Promise<void> | undefined,
  force = false,
): Promise<void> {
  const pending = [...runs].map((run) => {
    run.stopped = true;
    run.install?.abort();
    const child = run.child ?? run.ending;
    return child
      ? Promise.resolve(stopChild(child, kill, force)).then(() => retry(run))
      : undefined;
  });
  return Promise.allSettled(pending).then(() => undefined);
}

/** Descendants can survive their leader, so query the group even after its exit event. */
export function groupAlive(child: ChildProcess): boolean {
  if (!child.pid) return false;
  if (process.platform === 'win32') return child.exitCode === null;
  try {
    process.kill(-child.pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

export async function waitForTurns(
  children: readonly ChildProcess[],
  force: (child: ChildProcess) => void | Promise<void>,
): Promise<void> {
  const until = Date.now() + 3000;
  let alive = children.filter(groupAlive);
  while (alive.length && Date.now() < until) {
    await new Promise<void>((done) => setTimeout(done, 25));
    alive = alive.filter(groupAlive);
  }
  await Promise.all(alive.map(force));
}

interface Shutdown {
  close: () => void;
  release: () => void;
  stop: () => Promise<void>;
  force: () => void;
}
interface ExitHost {
  on: (event: string, listener: () => void) => unknown;
  once: (event: string, listener: () => void) => unknown;
  exit: (code: number) => unknown;
}

/** Normal signals drain groups; synchronous Node exits get a last force-stop too. */
export function installShutdown(options: Shutdown, host: ExitHost = process): void {
  let quitting = false;
  const quit = () => {
    if (quitting) return;
    quitting = true;
    options.close();
    options.release();
    void options.stop().then(
      () => host.exit(0),
      () => host.exit(1),
    );
  };
  // `on`, not `once`: a second Ctrl+C during the wait must not fall to Node's default handler.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) host.on(signal, quit);
  host.once('exit', options.force);
}
