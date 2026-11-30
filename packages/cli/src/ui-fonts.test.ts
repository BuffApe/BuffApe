// The studio's page carries its own typefaces: the CLI ships them with their licences and serves
// them from /fonts/, and the page names them, so it looks the same whether or not they are installed.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runningCli } from './bundled.ts';
import { createUiServer, listenLocal, type Runner, Stack } from './commands/ui/server.ts';

const root = mkdtempSync(join(tmpdir(), 'ape-ui-fonts-'));
const server = createUiServer({
  product: 'Fixture',
  token: 'fixture',
  script: async () => '',
  stack: new Stack(root, { app: '', admin: '', api: '' }),
  runner: { all: () => ({}) } as unknown as Runner,
  plan: () => ({ seeds: [], changes: [], prototypeHome: false }),
});
let origin = '';
beforeAll(async () => {
  origin = `http://127.0.0.1:${await listenLocal(server, 0)}`;
});
afterAll(async () => {
  await new Promise<void>((done) => server.close(() => done()));
  rmSync(root, { recursive: true, force: true });
});

const fonts = join(runningCli(), 'assets', 'fonts');

describe('the studio page carries its typefaces', () => {
  it.each([
    ['InterVariable.woff2', 'Inter-LICENSE.txt'],
    ['JetBrainsMono.woff2', 'JetBrainsMono-LICENSE.txt'],
  ])('serves %s as a WOFF2 font with its licence shipped beside it', async (file, licence) => {
    const answer = await fetch(`${origin}/fonts/${file}`);
    expect(answer.status).toBe(200);
    expect(answer.headers.get('content-type')).toBe('font/woff2');
    const body = Buffer.from(await answer.arrayBuffer());
    expect(body.subarray(0, 4).toString('latin1')).toBe('wOF2');
    expect(body.equals(readFileSync(join(fonts, file)))).toBe(true);
    expect(readFileSync(join(fonts, licence), 'utf8')).toContain(
      'SIL Open Font License, Version 1.1',
    );
  });

  it.each(['/fonts/Other.woff2', '/fonts/__proto__', '/fonts/../package.json'])(
    'answers only the two known fonts (%s is not found)',
    async (path) => {
      const answer = await fetch(`${origin}${path}`);
      expect(answer.status).toBe(404);
    },
  );

  it('links the faces from a stylesheet of their own, with no referrer, so no font request carries the page address', async () => {
    const html = await (await fetch(`${origin}/?token=fixture`)).text();
    expect(html).toContain(
      '<link rel="stylesheet" href="/fonts/fonts.css" referrerpolicy="no-referrer">',
    );
    expect(html).not.toContain('@font-face');
    const sheet = await fetch(`${origin}/fonts/fonts.css`);
    expect(sheet.headers.get('content-type')).toBe('text/css; charset=utf-8');
    const css = await sheet.text();
    expect(css).toContain('font-family:"Inter";src:url("/fonts/InterVariable.woff2")');
    expect(css).toContain('font-family:"JetBrains Mono";src:url("/fonts/JetBrainsMono.woff2")');
  });

  it('publishes the fonts with the CLI', () => {
    const manifest = JSON.parse(readFileSync(join(runningCli(), 'package.json'), 'utf8'));
    expect(manifest.files).toContain('assets');
  });
});
