// The prototype is for development only: a production build of the console has none of it.
import { fileURLToPath } from 'node:url';
import { VIEWER_MARKER } from '@buffcore/admin-shell/prototype';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';

type Output = { output: { type: string; code?: string; source?: unknown }[] };

describe('the production admin build', () => {
  it('contains no prototype viewer, scenes or sample data', async () => {
    const env = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production'; // Vitest sets `test`, which would build for development.
    try {
      const result = await build({
        root: fileURLToPath(new URL('../..', import.meta.url)),
        mode: 'production',
        logLevel: 'silent',
        build: { write: false },
      });
      const code = ([result].flat() as Output[])
        .flatMap((o) => o.output)
        .map((file) => (file.type === 'chunk' ? file.code : String(file.source)))
        .join('\n');
      expect(code.includes('playground.rail.notes')).toBe(true); // the console itself is there
      // The viewer, the sample data and the viewer's strings.
      const found = [VIEWER_MARKER, 'Groceries for Sunday', 'admin.prototype.'];
      expect(found.filter((text) => code.includes(text))).toEqual([]);
    } finally {
      process.env.NODE_ENV = env;
    }
  }, 120_000);
});
