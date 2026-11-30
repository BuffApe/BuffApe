import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

// Repository-only skills never ship to products, through either the CLI or the plugin.
const repositorySkills = new Set(['coordinate', 'ape-release']);

export function copyProductSkills(source, target) {
  const skills = readdirSync(source, { withFileTypes: true }).filter(
    (entry) => entry.isDirectory() && !repositorySkills.has(entry.name),
  );
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  for (const { name } of skills) {
    cpSync(join(source, name), join(target, name), { recursive: true });
  }
}
