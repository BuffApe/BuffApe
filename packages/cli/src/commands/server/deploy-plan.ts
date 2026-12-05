import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { apiFolder } from '../dev.ts';
import { surfaceDir } from '../prototype/export.ts';
import type { ImagePlan } from './image.ts';

// Where the product, its API, console and web app are, for the server image (split from deploy.ts).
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
  site: Pick<ImagePlan, 'name' | 'commit' | 'systemPackages'>,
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
  const { systemPackages, ...named } = site;
  return {
    ...named,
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
    ...(systemPackages?.length ? { systemPackages } : {}),
  };
}
