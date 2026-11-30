import { readdirSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** Inspect directory names only, following junctions without looping or loading product code. */
export function planningClaudeFolder(root: string): string | null {
  const pending = ['plan'];
  const seen = new Set<string>();
  while (pending.length) {
    const path = pending.pop() as string;
    const absolute = join(root, path);
    let canonical: string;
    try {
      canonical = realpathSync.native(absolute);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
    if (seen.has(canonical)) continue;
    seen.add(canonical);
    for (const entry of readdirSync(absolute, { withFileTypes: true })) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      const child = join(path, entry.name);
      if (entry.isSymbolicLink() && !statSync(join(root, child)).isDirectory()) continue;
      // Windows and macOS disks ignore case by default, so `.Claude` loads like `.claude`.
      const name = entry.name.toLowerCase();
      if (name === '.claude') return child.replaceAll('\\', '/');
      pending.push(child);
    }
  }
  return null;
}
