// `ape prototype export [<commit>]`: a commit's prototype as static files that run from a plain
// file server, with no API, database or development server. A scene needs no backend (its view
// gets everything as props, sample data included), so the export is two development builds of the
// commit checked out: the app's scene pages (Expo's web export) at the root, and the viewer with
// the admin's scene pages (Vite, under `prototype/`). `--base` serves it under another path.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { findRoot } from '../../project.ts';
import { exportBase, ROOT_BASE, relocate, viewerBase } from './export-base.ts';
import { t } from './messages.ts';
import { checkedOut, git, requireCommitted } from './report.ts';

/** `export.json`, at the export's root: which commit it is. */
export interface ExportedCommit {
  commit: string;
  exportedAt: string;
}

/** The root page: the export opens on the viewer. */
const OPEN_VIEWER = `<!doctype html>
<html><head><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=prototype/"></head>
<body><a href="prototype/">prototype/</a></body></html>
`;

/** A surface's folder: `<root>/<name>` (the playground) or `<root>/apps/<name>` (a product). */
export function surfaceDir(root: string, name: 'admin' | 'app'): string | undefined {
  return [join(root, name), join(root, 'apps', name)].find((dir) =>
    existsSync(join(dir, 'package.json')),
  );
}

/**
 * Lay the two builds out as one site, served from its root: the app's page (a single-page build
 * that routes by path) answers `/_scene/` too, the admin's `/prototype/_scene/`, and `/` opens the
 * viewer. Plain file servers answer `/_scene?…` with `/_scene/?…`, which the pages read alike.
 */
export async function arrange(out: string, exported: ExportedCommit, app: boolean): Promise<void> {
  if (app) {
    await mkdir(join(out, '_scene'), { recursive: true });
    await cp(join(out, 'index.html'), join(out, '_scene', 'index.html'));
  }
  await mkdir(join(out, 'prototype', '_scene'), { recursive: true });
  await cp(join(out, 'prototype', 'index.html'), join(out, 'prototype', '_scene', 'index.html'));
  await writeFile(join(out, 'index.html'), OPEN_VIEWER);
  await writeFile(join(out, 'export.json'), `${JSON.stringify(exported, null, 2)}\n`);
}

/** Run a build in a surface's folder; refuse when it fails. */
function build(cwd: string, command: string, env: Record<string, string> = {}): void {
  const result = spawnSync(command, {
    cwd,
    shell: true,
    stdio: ['ignore', 'inherit', 'inherit'],
    env: { ...process.env, ...env },
  });
  if (result.status !== 0) throw new Error(`The export's build failed in ${cwd}: ${command}`);
}

/**
 * The commit to export (a hash, a branch or a tag; the one checked out by default), as its short
 * hash. Refused unless it is the commit checked out, unchanged: the export is built from it.
 */
export function commitToExport(root: string, commit = 'HEAD'): string {
  let short: string;
  try {
    short = git(root, ['rev-parse', '--short', '--verify', `${commit}^{commit}`]);
  } catch {
    throw new Error(`There is no commit "${commit}" in this repository.`);
  }
  if (!checkedOut(root, short))
    throw new Error(
      `Commit ${short} isn't checked out. Check it out (git switch --detach ${short}), export, then switch back.`,
    );
  requireCommitted(root, `the export is built from commit ${short}`);
  return short;
}

/** Refuse to write over a folder that holds something other than an earlier export. */
async function requireExportFolder(out: string): Promise<void> {
  const files = await readdir(out).catch(() => [] as string[]);
  if (files.length > 0 && !files.includes('export.json'))
    throw new Error(`${out} isn't empty or an earlier export: name a new folder with --out.`);
}

/**
 * Build the commit checked out into `out` as one static site, replacing an earlier export there,
 * and name the commit in its `export.json`. Development builds: production ones leave the scenes
 * and the sample data out.
 */
export async function buildSite(
  root: string,
  out: string,
  exported: ExportedCommit,
  given = ROOT_BASE,
) {
  const base = exportBase(given);
  const admin = surfaceDir(root, 'admin');
  if (!admin) throw new Error('No admin console here: the viewer is part of it.');
  const app = surfaceDir(root, 'app');
  await requireExportFolder(out);
  await rm(out, { recursive: true, force: true });
  if (app) build(app, `pnpm exec expo export --platform web --dev --output-dir "${out}"`);
  build(
    admin,
    `pnpm exec vite build --base ${viewerBase(base)} --outDir "${out}/prototype" --emptyOutDir`,
    {
      NODE_ENV: 'development',
      // The app's scene pages are on the same site, at its root.
      VITE_APP_URL: '',
    },
  );
  await arrange(out, exported, Boolean(app));
  if (base !== ROOT_BASE) await relocate(out, Boolean(app), base);
}

/** `ape prototype export [<commit>] [--out <dir>] [--base <path>]` */
export async function exportCommit(
  text: string | undefined,
  options: { out?: string; base?: string },
) {
  const base = exportBase(options.base);
  const root = findRoot();
  const commit = commitToExport(root, text);
  const out = resolve(options.out ?? join(root, 'dist', `prototype-${commit}`));
  const started = performance.now();
  await buildSite(root, out, { commit, exportedAt: new Date().toISOString() }, base);
  const seconds = Math.round((performance.now() - started) / 1000);
  console.log(
    `\nThe prototype of commit ${commit} is in ${relative(process.cwd(), out) || '.'}, in ${seconds} s.`,
  );
  const serve =
    base === ROOT_BASE ? 'exportServe' : base === './' ? 'exportServeRelative' : 'exportServeBase';
  console.log(t(`prototype.${serve}`, { base }));
}
