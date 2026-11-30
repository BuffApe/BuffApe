// `ape build web`: the app's Expo web export and the console's production build, side by side in
// the commit's folder (`web/app`, `web/admin`). Production builds leave the prototype out (the
// scenes load behind `__DEV__`, the viewer behind Vite's development mode); the build checks it.
import { readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { quote, type Runner } from './runner.ts';
import { leaksIn } from './scan.ts';
import { addresses, type Target } from './target.ts';

/** `VIEWER_MARKER` in `@buffcore/admin-shell/prototype`: found in a build, the viewer is in it. */
export const VIEWER_MARKER = 'ape-prototype-viewer';

export interface Step {
  outputs: string[];
  /** Why it failed, in words; none when it worked. */
  error?: string;
}

/** Whether any of a folder's scripts and pages holds the prototype viewer. */
async function holdsViewer(dir: string): Promise<boolean> {
  const files = await readdir(dir, { recursive: true, withFileTypes: true });
  for (const file of files) {
    if (!file.isFile() || !/\.(js|html)$/.test(file.name)) continue;
    const text = await readFile(join(file.parentPath, file.name), 'utf8');
    if (text.includes(VIEWER_MARKER)) return true;
  }
  return false;
}

export async function buildWeb(target: Target, run: Runner): Promise<Step> {
  if (!target.app && !target.admin)
    throw new Error(`No app or admin console in ${target.root} (app/, admin/ or apps/…).`);
  const out = join(target.folder, 'web');
  await rm(out, { recursive: true, force: true });
  const urls = addresses(target.root);
  const outputs: string[] = [];
  const production = { NODE_ENV: 'production' };

  if (target.app) {
    const dir = join(out, 'app');
    const env = { ...production, ...(urls.api ? { EXPO_PUBLIC_API_URL: urls.api } : {}) };
    const command = `pnpm exec expo export --platform web --output-dir ${quote(dir)}`;
    if (run(command, { cwd: target.app, env }).code !== 0)
      return { outputs, error: "The app's web export failed: see what Expo said above." };
    outputs.push(dir);
  }
  if (target.admin) {
    const dir = join(out, 'admin');
    const env = {
      ...production,
      ...(target.commit ? { VITE_APE_RELEASE: target.commit } : {}),
      ...(urls.api ? { VITE_API_URL: urls.api } : {}),
      ...(urls.app ? { VITE_APP_URL: urls.app } : {}),
    };
    const command = `pnpm exec vite build --outDir ${quote(dir)} --emptyOutDir`;
    if (run(command, { cwd: target.admin, env }).code !== 0)
      return { outputs, error: "The admin console's build failed: see what Vite said above." };
    outputs.push(dir);
  }
  for (const dir of outputs)
    if (await holdsViewer(dir))
      return {
        outputs,
        error: `The prototype viewer is in ${dir}: it must load only in development.`,
      };
  const leak = await leaksIn(target.root, outputs);
  return leak ? { outputs, error: leak } : { outputs };
}
