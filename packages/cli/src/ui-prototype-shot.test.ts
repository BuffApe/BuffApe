// The studio's picture route: what it takes, what it refuses, and the address it opens.
import type { MarkShotBody } from '@buffcore/contracts/workbench';
import { describe, expect, it, vi } from 'vitest';
import {
  browserShooter,
  prototypeShotRoute,
  SHOTS_AT_ONCE,
  type Shooter,
} from './commands/ui/prototype-shot-route.ts';
import type { UiRequest } from './commands/ui/routes.ts';

const body: MarkShotBody = {
  data: 'empty',
  locale: 'en',
  mode: 'dark',
  view: { width: 1280, height: 800 },
  marks: [{ n: 1, kind: 'area', box: { x: 1, y: 2, w: 30, h: 40 } }],
};
function route(app: boolean, shoot: Shooter = vi.fn(async () => Buffer.from('png'))) {
  const stack = {
    info: () => ({ app: 'http://127.0.0.1:8081', answers: { app, admin: true, api: true } }),
  };
  const handle = prototypeShotRoute({ stack } as never, undefined, shoot).handle;
  return (value: unknown) => handle({ body: async () => value } as unknown as UiRequest);
}

describe('POST /api/prototype/shot', () => {
  it("opens this studio's own app address at the marked data, and answers the picture", async () => {
    const shoot = vi.fn(async () => Buffer.from('png'));
    const answer = await route(true, shoot)(body);
    expect(answer).toEqual({ status: 200, body: { type: 'image/png', data: 'cG5n' } });
    const [url, asked] = shoot.mock.calls[0] as unknown as [URL, MarkShotBody];
    expect(url.origin).toBe('http://127.0.0.1:8081');
    expect(url.pathname).toBe('/prototype');
    expect(url.searchParams.get('data')).toBe('empty');
    expect(url.searchParams.get('mode')).toBe('dark');
    expect(asked).toEqual(body);
  });
  it.each([
    ['a host', { ...body, app: 'https://elsewhere.example.test' }],
    ['a note', { ...body, marks: [{ ...body.marks[0], note: 'the app data' }] }],
    ['no marks', { ...body, marks: [] }],
    ['a journey key that is not one', { ...body, journey: '../admin' }],
    ['a screen too large', { ...body, view: { width: 9000, height: 800 } }],
    [
      'a fractional point',
      {
        ...body,
        marks: [
          {
            n: 1,
            kind: 'draw',
            points: [
              [1.5, 2],
              [3, 4],
            ],
          },
        ],
      },
    ],
  ])('refuses a request with %s, and shoots nothing', async (_, value) => {
    const shoot = vi.fn(async () => Buffer.from('png'));
    expect((await route(true, shoot)(value)).status).toBe(400);
    expect(shoot).not.toHaveBeenCalled();
  });
  it('says so when the app is not running', async () => {
    expect((await route(false)(body)).status).toBe(409);
  });
  it('says why when the browser could not shoot it', async () => {
    const answer = await route(true, async () => {
      throw new Error('browser missing\nstack');
    })(body);
    expect(answer.status).toBe(503);
    expect(JSON.stringify(answer.body)).toContain('browser missing');
  });
});

describe("the studio's one browser for pictures", () => {
  it('launches once for many pictures asked together, and takes at most two at a time', async () => {
    const browser = { isConnected: () => true, close: vi.fn() };
    const launch = vi.fn(async () => browser as never);
    let now = 0;
    let most = 0;
    const shot = vi.fn(async () => {
      now += 1;
      most = Math.max(most, now);
      await new Promise((done) => setTimeout(done, 20));
      now -= 1;
      return Buffer.from('png');
    });
    const shooter = browserShooter(launch, shot);
    await Promise.all(
      Array.from({ length: 5 }, () => shooter(new URL('http://127.0.0.1:8081/prototype'), body)),
    );
    expect(launch).toHaveBeenCalledTimes(1);
    expect(shot).toHaveBeenCalledTimes(5);
    expect(most).toBe(SHOTS_AT_ONCE);
    await shooter.close();
    expect(browser.close).toHaveBeenCalledTimes(1);
  });
});
