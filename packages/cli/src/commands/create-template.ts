import { existsSync } from 'node:fs';
import { chmod, cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const templates = fileURLToPath(new URL('../../templates/', import.meta.url));
const product = join(templates, 'product');
const example = join(templates, 'example');
const RENAMES: Record<string, string> = { gitignore: '.gitignore', '_biome.json': 'biome.json' };

async function files(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await files(path)));
    else out.push(path);
  }
  return out;
}

/** Copy and fill the template (the example overrides its matching files). */
export async function writeTemplates(
  target: string,
  values: Record<string, string>,
  withExample: boolean,
  dirs = withExample ? [product, example] : [product],
) {
  const fill = (input: string) =>
    input.replace(/\{\{(\w+)\}\}/g, (match, key) => values[key] ?? match);
  const sources = new Map<string, string>();
  for (const dir of dirs)
    for (const source of await files(dir)) sources.set(relative(dir, source), source);
  const written: string[] = [];
  const skipped: string[] = [];
  for (const [rel, source] of sources) {
    const base = basename(rel);
    const dest = join(target, dirname(rel), fill(RENAMES[base] ?? base));
    const isHook = /^\.githooks[\\/]/.test(rel);
    if (existsSync(dest)) {
      if (isHook) await chmod(dest, 0o755);
      skipped.push(relative(target, dest));
      continue;
    }
    await mkdir(dirname(dest), { recursive: true });
    if (/\.(?:[ot]tf|woff2?)$/i.test(source)) await cp(source, dest);
    else
      await writeFile(dest, fill(await readFile(source, 'utf8')), { mode: isHook ? 0o755 : 0o666 });
    // Git runs hooks only when executable on macOS and Linux.
    if (isHook) await chmod(dest, 0o755);
    written.push(relative(target, dest));
  }
  return { written, skipped };
}
