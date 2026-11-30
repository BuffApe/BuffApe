import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { relPath, repoRootOf } from './inventory-files.ts';

/** Links into another checkout are not part of the product's installed release. */
async function inside(repo: string, path: string): Promise<boolean> {
  try {
    const relative = relPath(repo, await realpath(path));
    return relative !== '..' && !relative.startsWith('../') && !isAbsolute(relative);
  } catch {
    return false;
  }
}

/** The product, then @buffcore installs at its root and in apps/* and packages/*. */
async function bases(repo: string): Promise<{ path: string; source: string }[]> {
  const found = [{ path: repo, source: 'product' }];
  const scopes = [join(repo, 'node_modules', '@buffcore')];
  // Exactly the workspace globs in the product template; never walk the whole tree.
  for (const folder of ['apps', 'packages']) {
    const parent = join(repo, folder);
    if (!(await inside(repo, parent))) continue;
    for (const entry of await readdir(parent).catch(() => []))
      scopes.push(join(parent, entry, 'node_modules', '@buffcore'));
  }
  const releases = new Set<string>();
  for (const scope of scopes) {
    if (!(await inside(repo, scope))) continue;
    for (const entry of await readdir(scope).catch(() => [])) {
      const path = join(scope, entry);
      const manifest = join(path, 'package.json');
      if (!(await inside(repo, path)) || !(await inside(repo, manifest))) continue;
      try {
        const { name, version } = JSON.parse(await readFile(manifest, 'utf8'));
        if (name !== `@buffcore/${entry}` || typeof version !== 'string' || !version) continue;
        const source = `${name}@${version}`;
        if (releases.has(source)) continue;
        releases.add(source);
        found.push({ path, source });
      } catch {
        // Incomplete or malformed installs have no release docs to identify.
      }
    }
  }
  return found;
}

/** Skip unreadable subtrees, dependencies and links without losing readable siblings. */
async function readableFiles(dir: string, at = ''): Promise<string[]> {
  const found: string[] = [];
  const entries = await readdir(join(dir, at), { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const path = at ? `${at}/${entry.name}` : entry.name;
    if (entry.isFile()) found.push(path);
    else if (entry.isDirectory() && entry.name !== 'node_modules')
      found.push(...(await readableFiles(dir, path)));
  }
  return found;
}

/** Product docs and skills, or all shipped Markdown (including the CLI's skills and changelog). */
async function markdownFiles(repo: string, base: { path: string; source: string }) {
  if (base.source !== 'product')
    return (await readableFiles(base.path))
      .filter((f) => f.endsWith('.md'))
      .map((f) => join(base.path, f));
  const found: string[] = [];
  for (const dir of ['docs', '.claude/skills']) {
    const path = join(repo, dir);
    if (!(await inside(repo, path))) continue;
    const files = (await readableFiles(path)).filter((f) =>
      dir === 'docs' ? f.endsWith('.md') : /^[^/]+\/SKILL\.md$/.test(f),
    );
    found.push(...files.map((f) => join(path, f)));
  }
  return found;
}

/** Matching lines (any case), as `file:line: [source] text`. */
export async function searchDocs(root: string, query: string, limit = 100): Promise<string> {
  const repo = await realpath(repoRootOf(root));
  const needle = query.toLowerCase();
  const hits: string[] = [];
  const seen = new Set<string>();
  for (const base of await bases(repo)) {
    for (const file of await markdownFiles(repo, base)) {
      let lines: string[];
      try {
        const canonical = await realpath(file);
        if (seen.has(canonical)) continue;
        const info = await stat(canonical);
        if (!info.isFile() || info.size > 2 * 1024 * 1024) continue;
        lines = (await readFile(canonical, 'utf8')).split('\n');
        seen.add(canonical);
      } catch {
        // One unreadable, removed or oversized file must not hide the other docs.
        continue;
      }
      lines.forEach((line, i) => {
        if (line.toLowerCase().includes(needle))
          hits.push(`${relPath(repo, file)}:${i + 1}: [${base.source}] ${line.trim()}`);
      });
      if (hits.length >= limit) return hits.slice(0, limit).join('\n');
    }
  }
  return hits.join('\n') || 'No matches.';
}
