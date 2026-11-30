import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';
import { afterEach, expect, it, vi } from 'vitest';
import { addUiCommand } from './commands/ui/index.ts';
import { pageHtml } from './commands/ui/page.ts';
import { studioHelp } from './commands/ui/studio-state.ts';

afterEach(() => vi.unstubAllEnvs());

it.each([
  [
    'en_US.UTF-8',
    'Demo studio',
    'The studio: build and run your product on this computer',
    'Open the studio',
  ],
  [
    'es_ES.UTF-8',
    'Estudio de Demo',
    'El estudio: crea y ejecuta tu producto en este equipo',
    'Abrir el estudio',
  ],
])('names the page and both help lines in %s', (locale, title, help, preview) => {
  vi.stubEnv('LC_ALL', locale);
  expect(pageHtml('Demo')).toContain(`<title>${title}</title>`);
  const program = new Command();
  addUiCommand(program);
  expect(program.commands[0]?.description()).toBe(help);
  expect(studioHelp()).toContain(preview);
});

it('keeps the other name out of user-visible template, skill and studio catalog text', async () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
  const folders = ['.claude/skills', 'packages/cli/templates'];
  const oldName = /\bworkbench\b|\bbanco de trabajo\b|\bmesa de trabajo\b|\btaller\b/i;
  const misses: string[] = [];
  for (const folder of folders) {
    const base = join(root, folder);
    for (const file of await readdir(base, { recursive: true })) {
      if (!file.endsWith('.md')) continue;
      // Keep code paths and identifiers, which are not the page's name.
      const prose = (await readFile(join(base, file), 'utf8')).replace(/`[^`]*`/g, '');
      if (oldName.test(prose)) misses.push(join(folder, file));
    }
  }
  for (const folder of [
    'packages/admin-shell/src/workbench/i18n',
    'packages/admin-shell/src/workbench/studio/i18n',
    'packages/cli/src/commands/ui',
  ]) {
    for (const file of await readdir(join(root, folder), { recursive: true })) {
      if (!/\.(?:json|(?:en|es)\.ts)$/.test(file)) continue;
      const text = await readFile(join(root, folder, file), 'utf8');
      for (const line of text.split('\n')) {
        if (line.trimStart().startsWith('//')) continue;
        const value = line.replace(/^\s*['"][^'"]+['"]:\s*/, '');
        if (oldName.test(value)) misses.push(`${folder}/${file}: ${line.trim()}`);
      }
    }
  }
  expect(misses).toEqual([]);
});
