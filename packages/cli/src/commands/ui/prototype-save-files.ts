import { join, relative } from 'node:path';
import { screenFiles } from '../design/sources.ts';
import { saveBody } from './save-body.ts';
import { savePathReason } from './save-paths.ts';

// Generated folders from the product's ignore list, even if already tracked or force-added.
const output =
  /(?:^|\/)(?:node_modules|dist|coverage|\.turbo|\.expo|web-build|playwright-report|test-results)(?:\/|$)|\.(?:log|tsbuildinfo)$/i;

/** A proposal uses the save's existing path checks; unsafe entries never start selected. */
export function prototypeCandidates(root: string, files: string[]): string[] {
  return files.filter(
    (file) =>
      !output.test(file) &&
      saveBody.safeParse({ step: 'prototype', files: [file] }).success &&
      !savePathReason(root, [file]),
  );
}

/** Autopilot retains its existing artifact and screen defaults. */
export async function prototypeScreens(root: string, files: string[]): Promise<Set<string>> {
  return new Set(
    (
      await screenFiles(
        root,
        files.map((file) => join(root, file)),
      )
    ).map((file) => relative(root, file).replaceAll('\\', '/')),
  );
}
