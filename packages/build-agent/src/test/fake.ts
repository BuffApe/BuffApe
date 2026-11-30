// Fake build tools: each program a job runs does what the real one would leave behind (tar the
// archive's files, expo an ios/ folder, xcodebuild a .app, eas an IPA), so no Mac is needed.
import { mkdirSync, writeFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { type Agent, type AgentOptions, createAgent } from '../server.ts';
import type { Spawn } from '../spawn.ts';

export const TOKEN = 'a-test-token-of-at-least-32-characters';

const put = (path: string, text = '') => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};
const after = (args: string[], flag: string) => args[args.indexOf(flag) + 1] as string;

type Effect = (args: string[], cwd: string, output: (text: string) => void) => void;

export function fakeTools() {
  const calls: { argv: string[]; cwd: string; env: NodeJS.ProcessEnv }[] = [];
  /** A program that fails: its exit code and what it prints first. */
  const fails: Record<string, { code: number; said?: string }> = {};
  const holds = new Map<string, Promise<void>>();
  /** The files the archive holds, by path from its root. */
  const tree: Record<string, string> = { 'package.json': '{}', 'pnpm-lock.yaml': '' };
  const effects: Record<string, Effect> = {
    tar: (args) => {
      for (const [path, text] of Object.entries(tree)) put(join(after(args, '-C'), path), text);
    },
    pnpm: (_, __, output) => output('Packages: +812\n'),
    expo: (_, cwd) => {
      mkdirSync(join(cwd, 'ios', 'App.xcworkspace'), { recursive: true });
      put(join(cwd, 'ios', 'App', 'Info.plist'));
    },
    xcodebuild: (args, _, output) => {
      const products = join(after(args, '-derivedDataPath'), 'Build', 'Products');
      put(join(products, 'Release-iphonesimulator', 'App.app', 'Info.plist'));
      output('** BUILD SUCCEEDED **\n');
    },
    ditto: (args) => put(args.at(-1) as string, 'zip'),
    plutil: (args, _, output) => output(args[1] === 'CFBundleVersion' ? '42\n' : '1.2.3\n'),
    eas: (args) => put(after(args, '--output'), 'ipa'),
    unzip: (args) => put(join(after(args, '-d'), 'Payload', 'App.app', 'Info.plist')),
  };

  const spawn: Spawn = async (argv, { cwd, env, output, signal }) => {
    const [program = '', ...args] = argv;
    calls.push({ argv: [...argv], cwd, env });
    const held = holds.get(program);
    if (held) {
      holds.delete(program);
      const stopped = new Promise((resolve) => signal.addEventListener('abort', resolve));
      await Promise.race([held, stopped]);
      if (signal.aborted) return null;
    }
    const fail = fails[program];
    if (fail) {
      output(fail.said ?? '');
      return fail.code;
    }
    effects[program]?.(args, cwd, output);
    return 0;
  };

  /** The next run of this program waits until the answer is called. */
  const hold = (program: string) => {
    let release = () => {};
    holds.set(program, new Promise<void>((resolve) => (release = resolve)));
    return () => release();
  };

  return { spawn, calls, fails, tree, hold, programs: () => calls.map((c) => c.argv[0]) };
}

export type Fake = ReturnType<typeof fakeTools>;

/** An agent on a free port, over fake tools, with a healthy Mac. */
export async function startAgent(fake: Fake, options: Partial<AgentOptions> = {}) {
  const dir = options.dir ?? (await mkdtemp(join(tmpdir(), 'build-agent-test-')));
  const agent: Agent = await createAgent({
    token: TOKEN,
    spawn: fake.spawn,
    health: async () => ({ ok: true, xcode: 'Xcode 26.5', freeGb: 120 }),
    ...options,
    dir,
  });
  await new Promise<void>((resolve) => agent.server.listen(0, '127.0.0.1', resolve));
  const { port } = agent.server.address() as AddressInfo;
  return { ...agent, dir, url: `http://127.0.0.1:${port}` };
}

/** Waits until the check passes (a job's state, say), at most 5 seconds. */
export async function until(check: () => Promise<boolean> | boolean): Promise<void> {
  for (let tries = 0; tries < 500; tries++) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('It never happened.');
}
