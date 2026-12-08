import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inject } from 'vitest';
import { builtPage } from '../commands/ui/page.ts';

/**
 * esbuild's `build` for a test file that serves the studio page: the run's one build, read back as
 * esbuild's output, so `bundlePage()` keeps its own handling of the page and its chunks without
 * bundling again. Use with `vi.mock('esbuild', () => import('./test/studio-page-replay.ts'))`.
 */
export async function build(options: { outdir: string }) {
  // The run's one build (studio-page-setup.ts), in a folder laid out as a built CLI.
  const built = join(builtPage(inject('studioPage')), '..');
  const file = (name: string) => ({
    path: join(options.outdir, name),
    text: readFileSync(join(built, name), 'utf8'),
  });
  const chunks = readdirSync(join(built, 'chunks')).map((name) => file(`chunks/${name}`));
  return { outputFiles: [file('page.js'), ...chunks] };
}
