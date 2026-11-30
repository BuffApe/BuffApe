#!/usr/bin/env node
// `ape`. Installed from the registry, the CLI is the JavaScript in `dist`. In BuffCore's repository,
// or a product linked to it (`ape link`), it is the TypeScript source, which tsx runs.
import { existsSync } from 'node:fs';

if (existsSync(new URL('../src/main.ts', import.meta.url))) {
  // An image built from BuffCore's repository loads tsx for every process already (image.ts).
  if (!process.env.NODE_OPTIONS?.includes('--import=tsx')) {
    const { register } = await import('tsx/esm/api');
    register();
  }
  await import('../src/main.ts');
} else {
  await import('../dist/main.js');
}
