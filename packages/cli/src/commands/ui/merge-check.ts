import { lstat, readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { MergeTools } from '../change-merge.ts';
import { shortCommit } from '../prototype/report.ts';
import { AutoAsk, autoT } from './autopilot-person.ts';
import { recordPrototypeRun } from './server.ts';
import { captureCheck, type DiagnosticRun } from './snapshot-diagnostics.ts';

export async function runMergeCheck(
  root: string,
  cwd: string,
  change: string,
  fallback: MergeTools['check'],
  measurements?: Parameters<MergeTools['check']>[3],
): Promise<DiagnosticRun> {
  const id = `change:${change}`;
  recordPrototypeRun(root, id, { state: 'running' });
  const result = await captureCheck(cwd, change, fallback, measurements);
  recordPrototypeRun(root, id, result);
  return result;
}

/** Merge checks own only these generated JSONs; restore them on success, failure or exception. */
export async function withCheckSnapshots(
  cwd: string,
  change: string,
  check: MergeTools['check'],
): Promise<boolean> {
  const parts = ['prototype', 'snapshots', shortCommit(cwd)];
  await ordinaryPaths(cwd, parts);
  const files = ['report.json', 'data.json', 'design.json'].map((name) =>
    join(cwd, ...parts, name),
  );
  const saved = await Promise.all(files.map(readSnapshot));
  try {
    return await check(cwd, change);
  } finally {
    await ordinaryPaths(cwd, parts);
    for (const [index, file] of files.entries()) {
      await ordinaryPaths(file, []);
      const bytes = saved[index];
      if (bytes) await writeFile(file, bytes);
      else await unlink(file).catch(missingOnly);
    }
  }
}

function missingOnly(error: NodeJS.ErrnoException): undefined {
  if (error.code !== 'ENOENT') throw error;
}

async function ordinaryPaths(root: string, parts: string[]): Promise<void> {
  let path = root;
  for (const part of ['', ...parts]) {
    path = join(path, part);
    const stat = await lstat(path).catch(missingOnly);
    if (stat?.isSymbolicLink()) throw new AutoAsk(autoT('auto.failed'));
  }
}

async function readSnapshot(file: string): Promise<Buffer | undefined> {
  await ordinaryPaths(file, []);
  return readFile(file).catch(missingOnly);
}
