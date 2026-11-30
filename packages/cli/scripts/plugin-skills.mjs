// Refresh the committed marketplace plugin from the same sources the CLI ships.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyProductSkills } from './product-skills.mjs';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const plugin = join(repo, 'plugins/buffcore');
const { version } = JSON.parse(readFileSync(join(repo, 'packages/cli/package.json'), 'utf8'));

copyProductSkills(join(repo, '.claude/skills'), join(plugin, 'skills'));
const manifest = join(plugin, '.claude-plugin/plugin.json');
mkdirSync(dirname(manifest), { recursive: true });
writeFileSync(
  manifest,
  `${JSON.stringify(
    {
      name: 'buffcore',
      version,
      description: 'BuffCore product skills and the ape development MCP server.',
    },
    null,
    2,
  )}\n`,
);
