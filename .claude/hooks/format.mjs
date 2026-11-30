// Claude Code hook (PostToolUse on Edit|Write): format the edited file with the Biome of the
// repository it belongs to, and apply safe fixes such as import order. Silent; never blocks.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

let input = '';
for await (const chunk of process.stdin) input += chunk;
const file = JSON.parse(input || '{}').tool_input?.file_path;

if (typeof file === 'string' && /\.(ts|tsx|js|mjs|json)$/.test(file)) {
  // The nearest folder with a biome.json is the repository whose rules apply.
  let dir = dirname(file);
  while (!existsSync(join(dir, 'biome.json')) && dirname(dir) !== dir) dir = dirname(dir);
  const biome = join(dir, 'node_modules', '@biomejs', 'biome', 'bin', 'biome');
  if (existsSync(biome)) {
    spawnSync(process.execPath, [biome, 'check', '--write', '--no-errors-on-unmatched', file], {
      cwd: dir,
      stdio: 'ignore',
    });
  }
}
