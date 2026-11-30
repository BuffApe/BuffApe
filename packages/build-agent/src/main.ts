// `build-agent serve` runs the agent on a Mac; `build-agent submit` sends it a job from anywhere.
// submit exits 0 when the build is made, 1 when it failed, 2 when it couldn't run.
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { AgentError, archiveOf, buildOnAgent, sayFailure } from './client.ts';
import type { Engine } from './params.ts';
import { createAgent } from './server.ts';

export const USAGE = `build-agent serve [--port 4590] [--host 0.0.0.0] [--data ~/buildagent]
build-agent submit <folder|archive> [--engine eas-local|simulator] [--app <folder>]
  [--profile <name>] [--env NAME=value]... [--secret NAME]... [--build-number <n>] [--out <folder>]
  (the agent's address and token in BUILD_AGENT_URL and BUILD_AGENT_TOKEN)
`;

type Write = (text: string) => void;

/** The token: `BUILD_AGENT_TOKEN`, or the data folder's `token` file. */
function tokenOf(env: NodeJS.ProcessEnv, data: string): string {
  const token = env.BUILD_AGENT_TOKEN ?? readFileSync(join(data, 'token'), 'utf8').trim();
  if (token.length < 32) throw new AgentError('The token must be at least 32 characters.');
  return token;
}

async function serve(args: string[], env: NodeJS.ProcessEnv, write: Write): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      port: { type: 'string', default: '4590' },
      host: { type: 'string', default: '0.0.0.0' },
      data: { type: 'string', default: join(homedir(), 'buildagent') },
    },
  });
  const { server, queue } = await createAgent({
    dir: values.data,
    token: tokenOf(env, values.data),
  });
  // launchd stops the agent with SIGTERM: its build stops with it, not after.
  const stop = () => void queue.stop().finally(() => process.exit(0));
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  await new Promise<void>((resolve) => server.listen(Number(values.port), values.host, resolve));
  write(`The build agent listens on ${values.host}:${values.port}, its jobs in ${values.data}.\n`);
  return 0;
}

/** `NAME=value` pairs, and secret names whose values come from this environment. */
function varsOf(pairs: string[], names: string[], env: NodeJS.ProcessEnv) {
  const bad = pairs.filter((pair) => pair.indexOf('=') < 1);
  if (bad.length) throw new AgentError(`--env takes NAME=value: ${bad.join(', ')}`);
  const plain = Object.fromEntries(
    pairs.map((pair) => [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)]),
  );
  const missing = names.filter((name) => env[name] === undefined);
  if (missing.length) throw new AgentError(`Not in the environment: ${missing.join(', ')}.`);
  return { plain, secrets: Object.fromEntries(names.map((name) => [name, env[name] as string])) };
}

async function submitCommand(
  args: string[],
  env: NodeJS.ProcessEnv,
  write: Write,
): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      engine: { type: 'string', default: 'eas-local' },
      app: { type: 'string' },
      profile: { type: 'string' },
      env: { type: 'string', multiple: true, default: [] },
      secret: { type: 'string', multiple: true, default: [] },
      'build-number': { type: 'string' },
      out: { type: 'string', default: '.' },
    },
  });
  const [source] = positionals;
  const { BUILD_AGENT_URL: url, BUILD_AGENT_TOKEN: token } = env;
  if (!source || !url || !token)
    throw new AgentError(
      `Name a folder or archive, with BUILD_AGENT_URL and BUILD_AGENT_TOKEN set.\n${USAGE}`,
    );
  const { plain, secrets } = varsOf(values.env, values.secret, env);
  const scratch = await mkdtemp(join(tmpdir(), 'build-agent-'));
  try {
    const archive = archiveOf(source, scratch);
    const params = {
      engine: values.engine as Engine,
      ...(values.app ? { app: values.app } : {}),
      ...(values.profile ? { profile: values.profile } : {}),
      env: plain,
      secrets,
      ...(values['build-number'] ? { buildNumber: values['build-number'] } : {}),
      ...(archive.commit ? { commit: archive.commit } : {}),
    };
    const { job, files } = await buildOnAgent({ url, token }, archive.file, params, {
      out: values.out,
      write,
    });
    if (job.state !== 'succeeded') {
      write(`\n${sayFailure(job)}\n`);
      return 1;
    }
    write(`\nThe build is made:\n${files.map((file) => `  ${file}\n`).join('')}`);
    return 0;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

/** Runs one command: its exit code. */
export async function main(
  argv: string[],
  env = process.env,
  write: Write = (t) => void process.stderr.write(t),
): Promise<number> {
  const [command, ...args] = argv;
  try {
    if (command === 'serve') return await serve(args, env, write);
    if (command === 'submit') return await submitCommand(args, env, write);
    write(USAGE);
    return 2;
  } catch (error) {
    write(`${(error as Error).message}\n`);
    return 2;
  }
}
