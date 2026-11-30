// `ape build ios --builder mac`: the commit sent to a Mac running BuffCore's build agent
// (`@buffcore/build-agent`), its log followed here on stderr, its files downloaded into the
// commit's folder. The Mac signs with its own `eas login`; `--simulator` builds unsigned.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { buildOnAgent, type JobInput } from '@buffcore/build-agent';
import { EXCLUDED } from '../server/build.ts';
import { workspaceOf } from '../server/deploy.ts';
import { quote, type Runner } from './runner.ts';
import { phoneLeaks } from './scan.ts';
import { addresses, type Target } from './target.ts';
import type { Step } from './web.ts';

/** Submit, follow and download: the agent's client, which the tests stand in for. */
export type BuildOnAgent = typeof buildOnAgent;

export async function buildOnMac(
  target: Target & { app: string },
  run: Runner,
  simulator: boolean,
  agent: BuildOnAgent = buildOnAgent,
): Promise<Step> {
  const { APE_IOS_BUILDER_URL: url, APE_IOS_BUILDER_TOKEN: token } = process.env;
  if (!url || !token)
    throw new Error(
      "A Mac build needs APE_IOS_BUILDER_URL and APE_IOS_BUILDER_TOKEN: the address of a Mac running BuffCore's build agent, and its token.",
    );
  const workspace = workspaceOf(target.root);
  if (target.changed)
    console.error(
      `Built from commit ${target.commit}: the changes since it stay out of the build.`,
    );
  const leak = await phoneLeaks(target, target.app, 'ios', run);
  if (leak) return { outputs: [], error: leak };
  const { api } = addresses(target.root);
  const dir = await mkdtemp(join(tmpdir(), 'ape-ios-'));
  try {
    const archive = join(dir, 'src.tar');
    const pack = `git archive --format=tar -o ${quote(archive)} HEAD -- . ${quote(EXCLUDED)}`;
    if (run(pack, { cwd: workspace, minutes: 5 }).code !== 0)
      return { outputs: [], error: "git archive couldn't pack the commit: see above." };
    const params: JobInput = {
      engine: simulator ? 'simulator' : 'eas-local',
      app: relative(workspace, target.app).replaceAll('\\', '/') || '.',
      env: api ? { EXPO_PUBLIC_API_URL: api } : {},
      ...(target.commit ? { commit: target.commit } : {}),
    };
    const write = (text: string) => void process.stderr.write(text);
    const out = join(target.folder, 'ios');
    const { job, files } = await agent({ url, token }, archive, params, { out, write });
    if (job.state !== 'succeeded')
      return {
        outputs: [],
        error: `The iOS build failed on the Mac: ${job.summary} See its log above.`,
      };
    return { outputs: files };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
