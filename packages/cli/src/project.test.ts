import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { testEnv } from '@buffcore/server/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { loadProject } from './project.ts';

// A product's composition may read `process.env` as it loads (a module only in development), so
// the CLI loads `.env` before it (`ape migrate`, `ape seed` and every command that opens the app).

describe('loadProject', () => {
  const saved = { ...process.env };
  let root = '';
  afterEach(() => {
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
    rmSync(root, { recursive: true, force: true });
  });

  it("loads the product's .env before its composition", async () => {
    root = mkdtempSync(join(tmpdir(), 'ape-project-'));
    const env = { ...testEnv(), APE_PROBE_COMPOSITION: 'from-dotenv' } as Record<string, unknown>;
    writeFileSync(
      join(root, '.env'),
      Object.entries(env)
        .filter(([, v]) => typeof v === 'string')
        .map(([k, v]) => `${k}=${v}`)
        .join('\n'),
    );
    mkdirSync(join(root, 'src'));
    writeFileSync(
      join(root, 'src', 'app.ts'),
      'export default { modules: [], probe: process.env.APE_PROBE_COMPOSITION };\n',
    );
    delete process.env.APE_PROBE_COMPOSITION;
    const { composition } = await loadProject(root);
    expect((composition as unknown as { probe?: string }).probe).toBe('from-dotenv');
  });
});
