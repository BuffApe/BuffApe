#!/usr/bin/env node
// `ape`. Installed from the registry, the CLI is the JavaScript in `dist`. In BuffCore's repository,
// or a product linked to it (`ape link`), it is the TypeScript source, which tsx runs.
import { existsSync } from 'node:fs';

// `ape lint` alone loads only its checks, not every command: it runs on every `pnpm lint`.
const lintOnly = process.argv.length === 3 && process.argv[2] === 'lint';

if (existsSync(new URL('../src/main.ts', import.meta.url))) {
  // An image built from BuffCore's repository loads tsx for every process already (image.ts).
  if (!process.env.NODE_OPTIONS?.includes('--import=tsx')) {
    const { register } = await import('tsx/esm/api');
    register();
  }
  if (lintOnly) await (await import('../src/commands/lint.ts')).lint();
  else await import('../src/main.ts');
} else if (lintOnly) await (await import('../dist/commands/lint.js')).lint();
else await import('../dist/main.js');
