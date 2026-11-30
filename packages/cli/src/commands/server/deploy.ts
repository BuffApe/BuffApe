// `ape deploy <ssh destination>`: the product's image (and each container's with a Dockerfile)
// built from the commit, loaded on a server `ape server setup` prepared, then the server's steps: a backup, migrations (BuffCore's first),
// restart and health, and the previous image again when the new one fails its health check
// (ARCHITECTURE's environments and deployment). A server already running this exact image is left
// as it is. The image is `image.ts`; the steps on the server, `deploy-script.ts`; `--local`,
// `deploy-local.ts`; how it ends, `deploy-result.ts`.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import type { ProductConfig } from '@buffcore/config';
import { findRoot, loadProduct } from '../../project.ts';
import { t as buildText } from '../build/server-text.ts';
import { apiFolder } from '../dev.ts';
import type { CatalogDeps } from '../extension/catalog-cache.ts';
import { refuseUnreviewed } from '../extension/catalog-commands.ts';
import { printIntakeWarnings } from '../intake-text.ts';
import { surfaceDir } from '../prototype/export.ts';
import { buildImages, type Local, local } from './build.ts';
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
import { intakeWarnings } from './deploy-warnings.ts';
import { stackDir } from './files.ts';
import { dockerfile, type ImagePlan } from './image.ts';
import { SCRIPT_COMMAND } from './script.ts';
import { type Output, type RemoteRead, type RemoteRun, ssh, sshRead } from './ssh.ts';

export interface DeployOptions {
  /** The SSH key, as `ssh -i`. */
  identity?: string;
  /** One line of JSON on stdout (`deploy-result.ts`); what the steps say goes to stderr. */
  json?: boolean;
}

const readJson = (file: string) =>
  JSON.parse(readFileSync(file, 'utf8')) as {
    name?: string;
    packageManager?: string;
    dependencies?: Record<string, string>;
  };

/** The folder with the lockfile: the product's, or the repository the product sits in. */
export function workspaceOf(root: string): string {
  for (let dir = root; ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'pnpm-lock.yaml'))) return dir;
    if (dirname(dir) === dir) throw new Error(`No pnpm-lock.yaml in ${root} or above.`);
  }
}

/** The image's plan: where the product, its API, its console and its web app are, and what they're called. */
export function imagePlan(
  root: string,
  workspace: string,
  site: Pick<ImagePlan, 'name' | 'commit'>,
): ImagePlan {
  const from = (dir: string) => relative(workspace, dir).replaceAll('\\', '/') || '.';
  const product = from(root);
  const api = from(join(root, apiFolder(root)));
  const admin = surfaceDir(root, 'admin');
  if (!admin) throw new Error(`No admin console in ${root} (admin/ or apps/admin/).`);
  const app = surfaceDir(root, 'app');
  const apiPackage = readJson(join(workspace, api, 'package.json'));
  if (!apiPackage.dependencies?.['@buffcore/cli']) {
    throw new Error(
      `${api}/package.json must list @buffcore/cli in its dependencies: the server runs one-off commands with its ape (Node runs the API and processes), and the image installs only what the API's package depends on.`,
    );
  }
  const pnpm = /^pnpm@(\d+\.\d+\.\d+)/.exec(
    readJson(join(workspace, 'package.json')).packageManager ?? '',
  );
  if (!pnpm) throw new Error(`${workspace}/package.json must name pnpm in packageManager.`);
  const names = {
    product: readJson(join(root, 'package.json')).name,
    api: apiPackage.name,
    admin: readJson(join(admin, 'package.json')).name,
    app: app && readJson(join(app, 'package.json')).name,
  };
  if (!names.product || !names.api || !names.admin || (app && !names.app))
    throw new Error("The product's, API's, console's and web app's package.json need names.");
  return {
    ...site,
    pnpm: pnpm[1] as string,
    dirs: { product, api, admin: from(admin), ...(app ? { app: from(app) } : {}) },
    packages: {
      product: names.product,
      api: names.api,
      admin: names.admin,
      ...(names.app ? { app: names.app } : {}),
    },
    ...(apiPackage.dependencies?.['@buffcore/cli']?.startsWith('workspace:')
      ? { sources: true }
      : {}),
  };
}

/** The stack's own services, which setup adds beside the product's. */
const STACK = ['postgres', 'redis', 'caddy', 'ape'];

/**
 * The server runs what `buffcore.config.ts` declares, since setup wrote its compose file from it:
 * a process added or removed since needs setup again, or it would quietly not run (or keep running).
 */
export function checkStack(
  product: Pick<ProductConfig, 'processes'>,
  state: Pick<ServerState, 'services'>,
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
  const { result, end } = tracking();
  try {
    const { product, workspace, commit, identity, ask, state, plan } = await prepareDeploy(
      destination,
      options,
      deps,
      result,
    );
    const { name } = product;
    const docker = dockerfile(plan);
    const run = remote(destination, identity, output);
    log(`Deploying ${name} at ${commit.sha.slice(0, 12)} to ${destination} (${state.api}).`);
    if (state.running === docker.source) {
      log(`${destination} already runs this image: nothing to change.`);
      await run(SCRIPT_COMMAND, healthScript(name, state));
      printIntakeWarnings(result.warnings, log);
      return end({ result: 'unchanged' });
    }
    const checks = deps.checks ?? checkDeploy;
    await checks(root, workspace, commit.sha, state, json, undefined, log);
    const where = { root, workspace, sha: commit.sha, platform: `linux/${state.arch}` };
    const { tags, built } = await buildImages(here, where, product, docker, {
      json: Boolean(options.json),
      log,
    });
    log(`Sending the image${tags.length > 1 ? 's' : ''} to ${destination}...`);
    await run(LOAD_COMMAND, here.save(tags));
    const tag = tags[0] as string;
    // Its ID as the server's Docker names it, which an approval for --local would name.
    result.image = (await ask(SCRIPT_COMMAND, imageIdScript(tag))).trim() || null;
    const image = { ref: tag, untag: true, ...(built.names.length ? { built } : {}) };
    result.warnings = intakeWarnings(await run(SCRIPT_COMMAND, deployScript(name, state, image)));
    printIntakeWarnings(result.warnings, log);
    for (const line of doneLines(destination, name, state, identity, Boolean(plan.dirs.app)))
      log(line);
    return end({ result: 'deployed' });
  } catch (error) {
    return end(outcomeOf(error));
  }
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
  const plan = imagePlan(root, workspace, { name, commit: commit.sha });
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
