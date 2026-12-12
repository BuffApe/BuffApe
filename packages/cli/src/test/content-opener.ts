// A product opener for the Content routes' tests (`ui-content.test.ts`), loaded by the real child
// (`content-child.ts`) in place of the CLI's `openApp`: its app comes from `fake.json` in the
// product's folder, and its one block's code from `block.mjs` there, imported as a product's code
// is. It writes `open` and `close` to `opened.log`, so a test sees each child open and close it.
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { App } from '@buffcore/server';

interface Fake {
  publish?: boolean;
  modules?: string[];
  /** Opening fails with this message. */
  fail?: string;
  /** Opening never finishes. */
  hang?: boolean;
}

export async function openApp(root: string): Promise<App> {
  const fake = JSON.parse(readFileSync(join(root, 'fake.json'), 'utf8')) as Fake;
  appendFileSync(join(root, 'opened.log'), 'open\n');
  if (fake.hang) await new Promise(() => setInterval(() => {}, 1000));
  if (fake.fail) throw new Error(fake.fail);
  const block = (await import(pathToFileURL(join(root, 'block.mjs')).href)) as { version: number };
  const studio = {
    read: async () => ({ pieces: [{ key: 'docs' }], block: block.version }),
    startDraft: async (_ctx: unknown, key: string) => {
      if (key === 'blog.gone') throw new Error('template_unknown');
      return { itemId: 'item-1', path: `/${key.replace('.', '/')}-draft` };
    },
  };
  const registries = new Map(
    fake.publish ? [['publish.studio', new Map([['publish', studio]])]] : [],
  );
  return {
    composition: { registries },
    modules: (fake.modules ?? []).map((key) => ({ key })),
    env: { APE_ADMIN_URL: 'http://127.0.0.1:4301' },
    ctx: () => ({}),
    close: async () => appendFileSync(join(root, 'opened.log'), 'close\n'),
  } as unknown as App;
}
