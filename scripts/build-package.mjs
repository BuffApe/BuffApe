// `pnpm build` in a package (docs/MONOREPO.md): `src` compiled by tsc to `dist` (JavaScript and
// types, `tsconfig.build.json`), and every other file in `src` the code reads at run time (string
// catalogs, the CLI's in-page script) copied beside it. Tests stay out.
import { execSync } from 'node:child_process';
import { cpSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const isTest = (name) => name === 'test' || /\.test\.tsx?$/.test(name);

function copyAssets(from, to) {
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    if (isTest(entry.name)) continue;
    const source = join(from, entry.name);
    if (entry.isDirectory()) copyAssets(source, join(to, entry.name));
    else if (!/\.tsx?$/.test(entry.name)) cpSync(source, join(to, entry.name));
  }
}

rmSync('dist', { recursive: true, force: true });
execSync('tsc -p tsconfig.build.json', { stdio: 'inherit' });
copyAssets('src', 'dist');
