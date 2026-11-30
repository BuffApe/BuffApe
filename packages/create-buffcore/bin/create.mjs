#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Both the checkout's src/index.ts and the release's dist/index.js have the same sibling bin.
const cli = fileURLToPath(new URL('../bin/ape.mjs', import.meta.resolve('@buffcore/cli')));
const result = spawnSync(process.execPath, [cli, 'create', ...process.argv.slice(2)], {
  stdio: 'inherit',
});
if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 2;
