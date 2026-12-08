import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestProject } from 'vitest/node';
import { runningCli } from '../bundled.ts';
import { writeBuiltPage } from '../commands/ui/page.ts';

declare module 'vitest' {
  export interface ProvidedContext {
    /** A folder laid out as a built CLI: the studio page in `dist/ui/page.js`, its chunks beside. */
    studioPage: string;
  }
}

// The studio page is bundled once per run, here, instead of once in every test file that serves
// it: each bundle holds esbuild's whole output in a worker's memory (studio-page-replay.ts).
export default async function setup(project: TestProject) {
  const cli = mkdtempSync(join(tmpdir(), 'ape-cli-studio-page-'));
  await writeBuiltPage(cli, runningCli());
  project.provide('studioPage', cli);
  return () => rmSync(cli, { recursive: true, force: true });
}
