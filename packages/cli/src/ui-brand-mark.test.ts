// The studio's top bar shows the mark: the CLI ships it and serves it from one fixed path, and
// nothing else under /brand/.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { workbenchApi } from '@buffcore/contracts/workbench';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runningCli } from './bundled.ts';
import { createUiServer, listenLocal, type Runner, Stack } from './commands/ui/server.ts';

const root = mkdtempSync(join(tmpdir(), 'ape-ui-mark-'));
const server = createUiServer({
  product: 'Fixture',
  token: 'fixture',
  script: async () => '',
  stack: new Stack(root, { app: '', admin: '', api: '' }),
  runner: { all: () => ({}) } as unknown as Runner,
  plan: () => ({ seeds: [], changes: [], prototypeHome: false }),
});
let origin = '';
let port = 0;
beforeAll(async () => {
  port = await listenLocal(server, 0);
  origin = `http://127.0.0.1:${port}`;
});

/** A GET sent as written: fetch would tidy `..` away before the server ever saw it. */
function raw(path: string, host = `127.0.0.1:${port}`): Promise<number> {
  return new Promise((done, fail) => {
    const sent = request({ host: '127.0.0.1', port, path, headers: { host } }, (answer) => {
      answer.resume();
      done(answer.statusCode ?? 0);
    });
    sent.on('error', fail);
    sent.end();
  });
}
afterAll(async () => {
  await new Promise<void>((done) => server.close(() => done()));
  rmSync(root, { recursive: true, force: true });
});

describe('the studio page shows the mark', () => {
  it('serves the shipped mark as a PNG, with no token needed', async () => {
    const answer = await fetch(`${origin}${workbenchApi.mark}`);
    expect(answer.status).toBe(200);
    expect(answer.headers.get('content-type')).toBe('image/png');
    expect(answer.headers.get('x-content-type-options')).toBe('nosniff');
    const body = Buffer.from(await answer.arrayBuffer());
    expect(body.subarray(1, 4).toString('latin1')).toBe('PNG');
    const shipped = readFileSync(join(runningCli(), 'assets', 'brand', 'ape-mark.png'));
    expect(body.equals(shipped)).toBe(true);
  });

  it.each([
    '/brand/other.png',
    '/brand/../package.json',
    '/brand/%2e%2e/package.json',
    '/brand/../assets/brand/ape-mark.png',
    '/brand/',
    '/brand/mark.png/x',
  ])('answers only the mark (%s is not found)', async (path) => {
    expect(await raw(path)).toBe(404);
  });

  it('sits behind the studio address check, as its fonts do', async () => {
    expect(await raw(workbenchApi.mark)).toBe(200);
    expect(await raw(workbenchApi.mark, 'elsewhere.test')).toBe(403);
  });

  it.each(['POST', 'PUT'])('answers only a GET for the mark (%s is not)', async (method) => {
    const answer = await fetch(`${origin}${workbenchApi.mark}`, { method });
    expect(answer.status).not.toBe(200);
  });
});
