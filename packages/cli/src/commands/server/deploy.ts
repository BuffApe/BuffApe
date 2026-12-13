import { homedir } from 'node:os';
import type { ProductConfig } from '@buffcore/config';
import { findRoot, loadProduct } from '../../project.ts';
import { t as buildText } from '../build/server-text.ts';
import type { CatalogDeps } from '../extension/catalog-cache.ts';
import { refuseUnreviewed } from '../extension/catalog-commands.ts';
import { printIntakeWarnings } from '../intake-text.ts';
import { buildImages, type Local, local } from './build.ts';
import { consolePaths } from './caddyfile.ts';
import { checkDeploy } from './deploy-chain.ts';
import { DeployRefused, type DeployResult, outcomeOf, tracking } from './deploy-result.ts';
import {
  deployScript,
  healthScript,
  imageIdScript,
  LOAD_COMMAND,
  parseState,
  type ServerState,
  stateScript,
} from './deploy-script.ts';
import type { VerifyRun } from './deploy-verify.ts';
import { intakeWarnings } from './deploy-warnings.ts';
import { hardeningMark, stackDir } from './files.ts';
import { dockerfile, type ImagePlan } from './image.ts';
import { type ImageReader, imageIdOf } from './image-id.ts';
import { consoleParts } from './pages.ts';
import { SCRIPT_COMMAND } from './script.ts';
import { type Output, type RemoteRead, type RemoteRun, ssh, sshRead } from './ssh.ts';
import { type PackageReader, packageVersions, systemPackagesOf } from './system-packages.ts';

export interface DeployOptions {
  /** The SSH key, as `ssh -i`. */
  identity?: string;
  /** One line of JSON on stdout (`deploy-result.ts`); what the steps say goes to stderr. */
  json?: boolean;
  /** Accept published records a newer release saved (going back): warnings, not refusals. */
  acceptNewerContent?: boolean;
}

import { imagePlan, workspaceOf } from './deploy-plan.ts';

export { imagePlan, workspaceOf };

/** The stack's own services, which setup adds beside the product's. */
const STACK = ['postgres', 'redis', 'caddy', 'ape'];

/**
 * The server runs what `buffcore.config.ts` declares, since setup wrote its compose file from it:
 * a process added or removed since needs setup again, or it would quietly not run (or keep running).
 */
export function checkStack(
  product: Pick<ProductConfig, 'processes' | 'hardening'>,
  state: Pick<ServerState, 'services' | 'hardening'>,
  destination: string,
): void {
  if (!state.services) return;
  const declared = ['api', ...(product.processes ?? []).map((p) => p.name)];
  const server = state.services.filter((s) => !STACK.includes(s));
  const added = declared.filter((s) => !server.includes(s));
  const gone = server.filter((s) => !declared.includes(s));
  if (added.length || gone.length) {
    const differ = [
      ...(added.length ? [`${added.join(', ')} declared but not on the server`] : []),
      ...(gone.length ? [`${gone.join(', ')} on the server but no longer declared`] : []),
    ];
    throw new DeployRefused(
      `${destination} runs other processes than buffcore.config.ts declares (${differ.join('; ')}): run ape server setup there again, then deploy. Nothing was changed.`,
    );
  }
  // A file from before hardening has no mark: it lacks the core-file limit every product now gets.
  const wanted = hardeningMark(product.hardening);
  if ((state.hardening ?? '') !== wanted)
    throw new DeployRefused(
      `${destination}'s compose file was written for ${state.hardening ? `other hardening (${state.hardening})` : 'a BuffCore without hardening'}, and buffcore.config.ts now asks for ${wanted}: run ape server setup there again, then deploy. Nothing was changed.`,
    );
}

export interface DeployDeps {
  root?: string;
  remote?: (destination: string, identity?: string, output?: Output) => RemoteRun;
  read?: (destination: string, identity?: string) => RemoteRead;
  local?: Local;
  log?: (line: string) => void;
  /** How the signed catalog is fetched (`catalog-cache.ts`); plain HTTPS when unset. */
  catalog?: CatalogDeps;
  /** Local checks before building; tests can stand in for git and pnpm as for Docker. */
  checks?: typeof checkDeploy;
  /** Runs the product's `pnpm verify` in the checks (`deploy-verify.ts`); tests stand in for it. */
  verify?: VerifyRun;
  /** Reads a local image's ID (`image-id.ts`); Docker when unset. */
  readImage?: ImageReader;
  /** Reads the built image's system package versions (`system-packages.ts`); Docker when unset. */
  readPackages?: PackageReader;
}

/**
 * `ape deploy`. Read the server, build if it runs something else, ship, then the server's steps.
 * Answers how it ended (`report` says it); the steps' own lines show as they run.
 */
export async function deploy(
  destination: string,
  options: DeployOptions,
  deps: DeployDeps = {},
): Promise<DeployResult> {
  const { root = findRoot(), remote = ssh, local: here = local } = deps;
  const json = Boolean(options.json);
  const log = deps.log ?? (options.json ? console.error : console.log);
  const output: Output = options.json ? 'stderr' : 'show';
  const { result, end, seen } = tracking();
  try {
    const { product, workspace, commit, identity, ask, state, plan } = await prepareDeploy(
      destination,
      options,
      deps,
      result,
    );
    const { name } = product;
    seen.first = !state.running;
    const docker = dockerfile(plan);
    const run = remote(destination, identity, output);
    log(`Deploying ${name} at ${commit.sha.slice(0, 12)} to ${destination} (${state.api}).`);
    if (state.running === docker.source) {
      log(`${destination} already runs this image: nothing to change.`);
      result.systemPackages = await runningPackages(
        `${name}:${docker.source}`,
        name,
        plan,
        deps,
        ask,
      );
      await run(SCRIPT_COMMAND, healthScript(name, state));
      printIntakeWarnings(result.warnings, log);
      return end({ result: 'unchanged' });
    }
    const checks = deps.checks ?? checkDeploy;
    await checks(root, workspace, commit.sha, state, json, undefined, log, deps.verify);
    const where = { root, workspace, sha: commit.sha, platform: `linux/${state.arch}` };
    const { tags, built } = await buildImages(here, where, product, docker, {
      json: Boolean(options.json),
      log,
      packages: plan.systemPackages,
    });
    result.systemPackages = await packageVersions(
      tags[0] as string,
      plan.systemPackages ?? [],
      where.platform,
      deps.readPackages,
    );
    log(`Sending the image${tags.length > 1 ? 's' : ''} to ${destination}...`);
    await run(LOAD_COMMAND, here.save(tags));
    const tag = tags[0] as string;
    // Its ID as the server's Docker names it, which an approval for --local would name.
    result.image = (await ask(SCRIPT_COMMAND, imageIdScript(tag))).trim() || null;
    const image = {
      ref: tag,
      untag: true,
      ...(built.names.length ? { built } : {}),
      acceptNewerContent: Boolean(options.acceptNewerContent),
    };
    result.warnings = intakeWarnings(await run(SCRIPT_COMMAND, deployScript(name, state, image)));
    printIntakeWarnings(result.warnings, log);
    for (const line of doneLines(destination, name, state, identity, Boolean(plan.dirs.app)))
      log(line);
    return end({ result: 'deployed' });
  } catch (error) {
    return end(outcomeOf(error));
  }
}

/**
 * When a package answers the root, the server's Caddyfile names the console's paths (setup wrote
 * them): an admin screen added or removed since, or a root package added or removed, needs setup
 * again, or Caddy would send the console's paths to the API (or the site's to the console).
 */
export async function checkConsole(
  root: string,
  product: Pick<ProductConfig, 'root'>,
  state: Pick<ServerState, 'console'>,
  destination: string,
): Promise<void> {
  const wanted = product.root ? consolePaths(await consoleParts(root)).split(' ') : [];
  const written = (state.console ?? '').split(/\s+/).filter(Boolean);
  const same = wanted.length === written.length && wanted.every((path) => written.includes(path));
  if (!same)
    throw new DeployRefused(
      `${destination}'s Caddyfile names other console paths than the admin console has now: run ape server setup there again, then deploy. Nothing was changed.`,
    );
}

/** Read-only preparation; keep the result's product and commit even when a later check refuses. */
async function prepareDeploy(
  destination: string,
  options: DeployOptions,
  deps: DeployDeps,
  result: DeployResult,
) {
  const { root = findRoot(), local: here = local } = deps;
  const log = deps.log ?? (options.json ? console.error : console.log);
  if (destination.startsWith('-')) throw new Error(`${destination} is not an SSH destination.`);
  const product = await loadProduct(root);
  const { name } = product;
  result.product = name;
  if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error(`${name} is not a name setup took.`);
  await refuseUnreviewed(root, deps.catalog ?? {}, log);
  const workspace = workspaceOf(root);
  const commit = here.commit(workspace);
  result.commit = commit.sha;
  if (commit.changed) throw new DeployRefused(buildText('build.server.changed'));
  const identity = options.identity?.replace(/^~(?=$|[\\/])/, homedir());
  const ask = (deps.read ?? sshRead)(destination, identity);
  const state = parseState(await ask(SCRIPT_COMMAND, stateScript(name)), destination, name);
  checkStack(product, state, destination);
  await checkConsole(root, product, state, destination);
  let systemPackages: string[];
  try {
    systemPackages = systemPackagesOf(product);
  } catch (error) {
    throw new DeployRefused((error as Error).message);
  }
  const plan = imagePlan(root, workspace, { name, commit: commit.sha, systemPackages });
  if (plan.dirs.app && !state.web)
    throw new DeployRefused(
      `${destination}'s web server doesn't serve the web app yet (setup before ape deploy shipped it): run ape server setup there again, then deploy. Nothing was changed.`,
    );
  return { product, workspace, commit, identity, ask, state, plan };
}

/** What deploy says when it's done: where each part is; after a first deploy, how to make the first Owner. */
export function doneLines(
  destination: string,
  name: string,
  state: ServerState,
  identity?: string,
  web = false,
): string[] {
  const sshTo = `ssh -t ${identity ? `-i ${identity} ` : ''}${destination}`;
  return [
    `Deployed: ${state.api} runs the new image and answers healthy (the API, and the console at the same address).`,
    ...(web ? [`The web app: ${state.app}, calling the API at ${state.api}.`] : []),
    ...(state.running
      ? []
      : [
          'The first Owner, once: on the server, this asks for their password (never type it on a command line):',
          `  ${sshTo} sudo docker compose -f ${stackDir(name)}/compose.yml run --rm ape owner add <email>`,
        ]),
  ];
}

/**
 * An unchanged deploy's versions: the image this computer built for the server last time, only
 * when it is still here and its ID is the one the server runs (a rebuild of the same source may
 * hold newer packages); null otherwise, never a guess.
 */
async function runningPackages(
  image: string,
  name: string,
  plan: ImagePlan,
  deps: DeployDeps,
  ask: RemoteRead,
) {
  const names = plan.systemPackages ?? [];
  if (!names.length) return {};
  try {
    const running = (await ask(SCRIPT_COMMAND, imageIdScript(name))).trim();
    if (!running || running !== (await imageIdOf(image, deps.readImage))) return null;
    return await packageVersions(image, names, undefined, deps.readPackages);
  } catch {
    return null;
  }
}
