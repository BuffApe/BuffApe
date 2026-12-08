// The files `ape plan sources add <path...>` brings: a file under its own name, a folder under its
// name with its tree. Links are refused (what they point at could be anywhere); history, installed
// packages and hidden files are left out and named. Reading stops once the cap is passed.
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import type { SourceFile } from './add.ts';
import { MAX_SOURCE_BYTES, MAX_SOURCE_FILES, skippedName } from './limits.ts';
import { refuse } from './messages.ts';

export interface Collected {
  files: SourceFile[];
  skipped: string[];
}

const MB = 1024 * 1024;

function stat(path: string, shown: string) {
  try {
    return lstatSync(path);
  } catch {
    throw refuse('planSources.missing', { path: shown });
  }
}

export function collectSources(paths: readonly string[], cwd = process.cwd()): Collected {
  const files: SourceFile[] = [];
  const skipped: string[] = [];
  let bytes = 0;
  const take = (absolute: string, path: string) => {
    const info = stat(absolute, path);
    if (info.isSymbolicLink()) throw refuse('planSources.link', { path });
    if (info.isDirectory()) {
      for (const name of readdirSync(absolute).sort()) {
        const child = `${path}/${name}`;
        if (skippedName(name)) skipped.push(child);
        else take(join(absolute, name), child);
      }
      return;
    }
    if (!info.isFile()) throw refuse('planSources.link', { path });
    bytes += info.size;
    // A zip unpacks later under its own guards; plain files are capped as they are read.
    if (bytes > MAX_SOURCE_BYTES)
      throw refuse('planSources.bytes', {
        max: MAX_SOURCE_BYTES / MB,
        size: Math.ceil((bytes / MB) * 10) / 10,
      });
    if (files.length >= MAX_SOURCE_FILES)
      throw refuse('planSources.files', { max: MAX_SOURCE_FILES, count: files.length + 1 });
    files.push({ path, bytes: readFileSync(absolute) });
  };
  for (const given of paths) {
    const absolute = resolve(cwd, given);
    const name = basename(absolute);
    if (skippedName(name)) skipped.push(name);
    else take(absolute, name);
  }
  return { files, skipped };
}
