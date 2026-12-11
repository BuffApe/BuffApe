/**
 * The fake ACP agent's process scenarios (see `fake-acp-agent.ts`): a grandchild that lives until
 * killed, kept or orphaned, with both pids written to `pids.json` for the test.
 */
import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const cwd = process.cwd();
/** On the grandchild's command line, with its folder, so a test's cleanup can prove it its own. */
export const GRANDCHILD = 'acp-fake-grandchild';
export const forever = () => new Promise<never>(() => setInterval(() => undefined, 60_000));

function startTree(detached = false) {
  const grandchild = spawn(
    process.execPath,
    ['-e', 'setInterval(() => {}, 1000)', GRANDCHILD, cwd],
    {
      stdio: 'ignore',
      windowsHide: true,
      detached,
    },
  );
  grandchild.unref();
  writeFileSync(
    join(cwd, 'pids.json'),
    JSON.stringify({ agent: process.pid, grandchild: grandchild.pid }),
  );
}

export const PROCESS_SCENARIOS = {
  tree: async () => {
    startTree();
    return forever();
  },
  /** A detached grandchild, then the agent exits while it lives. */
  orphan: async () => {
    startTree(true);
    // Until the bridge has noted the grandchild (the test's helper writes it): an event, not a time.
    const until = Date.now() + 120_000;
    while (!existsSync(join(cwd, 'noted.json')) && Date.now() < until)
      await new Promise((done) => setTimeout(done, 50));
    process.exit(0);
  },
};
