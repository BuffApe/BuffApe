import {
  existsSync,
  linkSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { studioStateSchema, type Viewer } from '@buffcore/contracts/workbench';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appIconFact, readAppIcon, validateIcon } from './commands/ui/app-icon.ts';
import { appIconRoutes } from './commands/ui/app-icon-route.ts';
import { brandFingerprint } from './commands/ui/brand-approval.ts';
import { contentHash, type HostSave } from './commands/ui/host-save.ts';
import type { Runner } from './commands/ui/runner.ts';
import { saveRoute } from './commands/ui/save-route.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioRoutes } from './commands/ui/studio-routes.ts';
import { studioState } from './commands/ui/studio-state.ts';
import { clearProducts, git, product } from './test/autopilot-fixture.ts';

// A test can hold or fail the rename that publishes the icon; otherwise the real one runs.
const gate = vi.hoisted(() => ({
  before: undefined as undefined | ((from: string, to: string) => Promise<void>),
}));
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>();
  return {
    ...real,
    rename: async (from: string, to: string) => {
      await gate.before?.(from, to);
      return real.rename(from, to);
    },
  };
});

// Real Git and a server per test: more than the default 5 s on a loaded PC.
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const servers: Server[] = [];
const folders: string[] = [];
afterEach(async () => {
  gate.before = undefined;
  for (const server of servers.splice(0))
    await new Promise<void>((done) => server.close(() => done()));
  for (const folder of folders.splice(0)) {
    if (!folder.startsWith(join(tmpdir(), 'buffcore-icon-'))) throw new Error('unexpected path');
    rmSync(folder, { recursive: true, force: true });
  }
  clearProducts();
});

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** A PNG's signature and header (all the server reads), padded to `total` bytes. */
function png(width = 1024, height = 1024, total = 200) {
  const header = Buffer.alloc(25);
  header.writeUInt32BE(13, 0);
  header.write('IHDR', 4, 'latin1');
  header.writeUInt32BE(width, 8);
  header.writeUInt32BE(height, 12);
  header.set([8, 6, 0, 0, 0], 16);
  const head = Buffer.concat([SIGNATURE, header]);
  return Buffer.concat([head, Buffer.alloc(Math.max(0, total - head.length), 7)]);
}
const base64 = (bytes: Buffer | string) => Buffer.from(bytes).toString('base64');
const icon = (root: string) => join(root, 'design/app-icon.png');
const sentence = {
  notPng: 'The app icon must be a PNG file.',
  wrongSize: 'The app icon must be exactly 1024 by 1024 pixels.',
  tooBig: 'The app icon must be 1 MB or smaller.',
};
const jpeg = Buffer.from([
  0xff,
  0xd8,
  0xff,
  0xe0,
  0,
  0x10,
  0x4a,
  0x46,
  0x49,
  0x46,
  ...Array(30).fill(0),
]);

const owner: Viewer = { name: 'Owner', role: 'owner', rights: 'all', own: true };

/** The studio's own routes on a local token server, or hosted when a seat (null: signed out) is given. */
async function serve(root: string, seat?: Viewer | null, save?: HostSave) {
  const stack = new Stack(root, { app: '', admin: '', api: '' }, undefined, async () => false);
  const options = {
    product: 'Fixture',
    stack,
    runner: { all: () => ({}), run: () => true } as unknown as Runner,
    plan: () => ({ seeds: [], changes: [], prototypeHome: false }),
  };
  const state = studioState(root, options, async () => []);
  const server = createUiServer({
    ...options,
    script: async () => '',
    ...(seat === undefined
      ? { token: 'tok' }
      : { signIn: async () => (seat ? { viewer: seat } : null), save }),
    routes: [...studioRoutes(root, state), saveRoute(root)],
  });
  servers.push(server);
  const port = await listenLocal(server, 0);
  const origin = `http://127.0.0.1:${port}`;
  const call = (path: string, body?: unknown, token: string | null = 'tok') =>
    fetch(`${origin}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...(token && seat === undefined ? { 'x-ape-token': token } : {}), origin },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return { call, state };
}
const upload = (f: Awaited<ReturnType<typeof serve>>, bytes: Buffer | string) =>
  f.call('/api/brand/icon', { data: base64(bytes) });

describe('the app icon file', () => {
  it('validates only a PNG of exactly 1024 by 1024 and at most 1 MB', () => {
    expect(validateIcon(png())).toEqual({ ok: true });
    expect(validateIcon(Buffer.from('GIF89a'))).toEqual({ ok: false, reason: 'not-png' });
    expect(validateIcon(png().subarray(0, 20))).toEqual({ ok: false, reason: 'not-png' });
    const forged = png();
    forged[1] = 0x51;
    expect(validateIcon(forged)).toEqual({ ok: false, reason: 'not-png' });
    expect(validateIcon(png(1024, 1000))).toEqual({ ok: false, reason: 'wrong-size' });
    expect(validateIcon(png(1000, 1024))).toEqual({ ok: false, reason: 'wrong-size' });
    expect(validateIcon(png(1024, 1024, 1024 * 1024))).toEqual({ ok: true });
    expect(validateIcon(png(1024, 1024, 1024 * 1024 + 1))).toEqual({
      ok: false,
      reason: 'too-big',
    });
  });

  it('reads a regular single-link file and nothing else', () => {
    const root = product();
    expect(readAppIcon(root)).toBeNull();
    writeFileSync(icon(root), '');
    expect(readAppIcon(root)).toBeNull();
    const bytes = png();
    writeFileSync(icon(root), bytes);
    expect(readAppIcon(root)?.bytes.equals(bytes)).toBe(true);
    expect(readAppIcon(root)?.fingerprint).toBe(contentHash(bytes));
    expect(appIconFact(root)).toEqual({ bytes: bytes.length, fingerprint: contentHash(bytes) });
    writeFileSync(icon(root), png(1024, 1024, 1024 * 1024 + 1));
    expect(readAppIcon(root)).toBeNull();
    writeFileSync(icon(root), bytes);
    linkSync(icon(root), join(root, 'other.png'));
    expect(readAppIcon(root)).toBeNull();
  });
});

describe('the app icon read', () => {
  it('is null for a regular file that is not a 1024 PNG', () => {
    const root = product();
    writeFileSync(icon(root), '<html><body>not an image</body></html>');
    expect(readAppIcon(root)).toBeNull();
    expect(appIconFact(root)).toBeNull();
    writeFileSync(icon(root), png(512, 512));
    expect(readAppIcon(root)).toBeNull();
    writeFileSync(icon(root), png());
    expect(readAppIcon(root)).not.toBeNull();
  });

  it('reads the file again only when its size, mtime or inode changes', () => {
    const root = product();
    const first = png(1024, 1024, 300);
    writeFileSync(icon(root), first);
    const then = new Date('2026-01-01T00:00:00Z');
    utimesSync(icon(root), then, then);
    expect(readAppIcon(root)?.fingerprint).toBe(contentHash(first));
    // Same size, same mtime, same inode: the known answer, no read and no hash.
    const sneaky = Buffer.from(first);
    sneaky[100] = 9;
    writeFileSync(icon(root), sneaky);
    utimesSync(icon(root), then, then);
    expect(readAppIcon(root)?.fingerprint).toBe(contentHash(first));
    // The same size at another mtime is a change.
    utimesSync(icon(root), new Date('2026-01-02T00:00:00Z'), new Date('2026-01-02T00:00:00Z'));
    expect(readAppIcon(root)?.fingerprint).toBe(contentHash(sneaky));
    // Another size is a change; a file that stops being valid is null, not the old icon.
    const bigger = png(1024, 1024, 400);
    writeFileSync(icon(root), bigger);
    expect(readAppIcon(root)?.fingerprint).toBe(contentHash(bigger));
    writeFileSync(icon(root), '<html>');
    expect(readAppIcon(root)).toBeNull();
  });

  it('reads again a file changed within two seconds of the last read, even at the same size, mtime and inode', () => {
    const root = product();
    const first = png(1024, 1024, 300);
    writeFileSync(icon(root), first);
    expect(readAppIcon(root)?.fingerprint).toBe(contentHash(first));
    const { mtime } = statSync(icon(root));
    // A same-size rewrite in place inside one timestamp tick: same size, mtime and inode.
    const next = Buffer.from(first);
    next[100] = 9;
    writeFileSync(icon(root), next);
    utimesSync(icon(root), mtime, mtime);
    expect(readAppIcon(root)?.fingerprint).toBe(contentHash(next));
    writeFileSync(icon(root), '<html>'.padEnd(first.length, ' '));
    utimesSync(icon(root), mtime, mtime);
    expect(readAppIcon(root)).toBeNull();
  });
});

describe('the app icon routes on the local studio', () => {
  it('writes a valid PNG, serves the same bytes and lists the fact', async () => {
    const f = await serve(product());
    expect((await f.state()).appIcon).toBeNull();
    expect((await f.call('/api/brand/icon')).status).toBe(404);
    const bytes = png(1024, 1024, 5000);
    const saved = await upload(f, bytes);
    expect(saved.status).toBe(202);
    expect(await saved.json()).toEqual({ ok: true });
    const got = await f.call('/api/brand/icon');
    expect(got.status).toBe(200);
    expect(got.headers.get('content-type')).toBe('image/png');
    expect(got.headers.get('cache-control')).toBe('no-store');
    expect(got.headers.get('x-content-type-options')).toBe('nosniff');
    expect(Buffer.from(await got.arrayBuffer()).equals(bytes)).toBe(true);
    expect((await f.state()).appIcon).toEqual({ bytes: 5000, fingerprint: contentHash(bytes) });
  });

  it('writes the file in the product and changes the fact with it', async () => {
    const root = product();
    const f = await serve(root);
    const first = png(1024, 1024, 300);
    await upload(f, first);
    expect(readFileSync(icon(root)).equals(first)).toBe(true);
    const second = png(1024, 1024, 400);
    expect((await upload(f, second)).status).toBe(202);
    expect(readFileSync(icon(root)).equals(second)).toBe(true);
    expect((await f.state()).appIcon).toEqual({ bytes: 400, fingerprint: contentHash(second) });
    const studio = studioStateSchema.parse(await (await f.call('/api/studio')).json());
    expect(studio.appIcon).toEqual({ bytes: 400, fingerprint: contentHash(second) });
    rmSync(icon(root));
    expect((await f.state()).appIcon).toBeNull();
  });

  it.each([
    ['a JPEG', jpeg, sentence.notPng],
    ['a GIF', Buffer.from(`GIF89a${'\0'.repeat(40)}`), sentence.notPng],
    [
      'an SVG',
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1024"/>'),
      sentence.notPng,
    ],
    ['a PNG of 1024 by 1000', png(1024, 1000), sentence.wrongSize],
    ['a PNG of 1000 by 1024', png(1000, 1024), sentence.wrongSize],
    ['a PNG over 1 MB', png(1024, 1024, 1024 * 1024 + 1), sentence.tooBig],
  ])('refuses %s with its sentence and writes nothing', async (_name, bytes, error) => {
    const root = product();
    const f = await serve(root);
    const answer = await upload(f, bytes);
    expect(answer.status).toBe(400);
    expect(await answer.json()).toEqual({ ok: false, error });
    expect(existsSync(icon(root))).toBe(false);
  });

  it('refuses an empty body, no data, bad base64 and a body far over 1 MB', async () => {
    const root = product();
    const f = await serve(root);
    for (const body of [
      { data: '' },
      {},
      { data: '!!not base64!!' },
      { data: `${base64(png())}$` },
      { data: 'iVBO', extra: 1 },
    ]) {
      const answer = await f.call('/api/brand/icon', body);
      expect(answer.status).toBe(400);
      expect(await answer.json()).toEqual({ ok: false, error: sentence.notPng });
    }
    const huge = await upload(f, png(1024, 1024, 3 * 1024 * 1024));
    expect(huge.status).toBe(413);
    expect(await huge.json()).toEqual({ ok: false, error: sentence.tooBig });
    expect(existsSync(icon(root))).toBe(false);
  });

  it('needs the token', async () => {
    const root = product();
    const f = await serve(root);
    expect((await f.call('/api/brand/icon', { data: base64(png()) }, null)).status).toBe(403);
    expect((await f.call('/api/brand/icon', undefined, null)).status).toBe(403);
    expect((await f.call('/api/brand/icon', { data: base64(png()) }, 'wrong')).status).toBe(403);
    expect(existsSync(icon(root))).toBe(false);
  });

  it("offers the icon in Brand's reviewed Save and leaves the brand fingerprint alone", async () => {
    const root = product();
    const f = await serve(root);
    const fingerprint = await brandFingerprint(root, 'neutral');
    await upload(f, png());
    expect(await brandFingerprint(root, 'neutral')).toBe(fingerprint);
    const preview = await (await f.call('/api/save', { step: 'brand' })).json();
    expect(preview.ok).toBe(false);
    expect(preview.preview).toEqual(['design/app-icon.png']);
    const saved = await (
      await f.call('/api/save', {
        step: 'brand',
        files: preview.preview,
        fingerprint: preview.fingerprint,
      })
    ).json();
    expect(saved.ok).toBe(true);
    expect(git(root, 'ls-tree', '--name-only', 'HEAD', 'design/app-icon.png')).toBe(
      'design/app-icon.png',
    );
    expect(await brandFingerprint(root, 'neutral')).toBe(fingerprint);
  });
});

describe('the app icon is written whole', () => {
  it('writes beside the file and renames it over, so a reader sees the old or the new icon', async () => {
    const root = product();
    const old = png(1024, 1024, 300);
    writeFileSync(icon(root), old);
    const next = png(1024, 1024, 900_000);
    const seen: { from: string; to: string; temp: boolean; target: boolean; read: boolean }[] = [];
    gate.before = async (from, to) => {
      seen.push({
        from,
        to,
        temp: readFileSync(from).equals(next),
        target: readFileSync(icon(root)).equals(old),
        read: readAppIcon(root)?.bytes.equals(old) === true,
      });
    };
    const f = await serve(root);
    expect((await upload(f, next)).status).toBe(202);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ to: icon(root), temp: true, target: true, read: true });
    expect(join(seen[0]?.from ?? '', '..')).toBe(join(icon(root), '..'));
    expect(readFileSync(icon(root)).equals(next)).toBe(true);
    expect(readdirSync(join(root, 'design')).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });

  it('keeps the old icon and leaves no temporary file when the rename fails', async () => {
    const root = product();
    const old = png(1024, 1024, 300);
    writeFileSync(icon(root), old);
    gate.before = async () => {
      throw new Error('EBUSY');
    };
    const f = await serve(root);
    const answer = await upload(f, png(1024, 1024, 500));
    expect(answer.status).toBe(500);
    expect(await answer.json()).toEqual({ ok: false, error: 'The app icon could not be saved.' });
    expect(readFileSync(icon(root)).equals(old)).toBe(true);
    expect(readdirSync(join(root, 'design')).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });

  it("runs under the studio's save lock: no other save or upload meanwhile", async () => {
    const root = product();
    let release = () => {};
    const held = new Promise<void>((done) => {
      release = done;
    });
    let entered = () => {};
    const inside = new Promise<void>((done) => {
      entered = done;
    });
    let holding = true;
    gate.before = async () => {
      if (!holding) return;
      holding = false;
      entered();
      await held;
    };
    const f = await serve(root);
    const first = upload(f, png());
    try {
      await inside;
      const busy = 'Another save is running. Wait for it to finish.';
      const second = await upload(f, png(1024, 1024, 400));
      expect(second.status).toBe(409);
      expect(await second.json()).toEqual({ ok: false, error: busy });
      const save = await (await f.call('/api/save', { step: 'brand' })).json();
      expect(save).toMatchObject({ ok: false, detail: busy });
    } finally {
      release();
    }
    expect((await first).status).toBe(202);
    expect((await upload(f, png(1024, 1024, 400))).status).toBe(202);
  });
});

describe('the app icon never goes through a link', () => {
  it('refuses a linked design folder and writes nothing outside it', async () => {
    const root = product();
    const outside = mkdtempSync(join(tmpdir(), 'buffcore-icon-'));
    folders.push(outside);
    renameSync(join(root, 'design'), join(outside, 'real'));
    symlinkSync(join(outside, 'real'), join(root, 'design'), 'junction');
    const f = await serve(root);
    const answer = await upload(f, png());
    expect(answer.status).toBe(409);
    expect(await answer.json()).toMatchObject({ ok: false });
    expect(existsSync(join(outside, 'real/app-icon.png'))).toBe(false);
    writeFileSync(join(outside, 'real/app-icon.png'), png());
    expect((await f.state()).appIcon).toBeNull();
    expect((await f.call('/api/brand/icon')).status).toBe(404);
  });

  it('refuses a target with another link and leaves the other file as it was', async () => {
    const root = product();
    const other = join(root, 'other.png');
    writeFileSync(other, 'untouched');
    linkSync(other, icon(root));
    const f = await serve(root);
    const answer = await upload(f, png());
    expect(answer.status).toBe(409);
    expect(await answer.json()).toEqual({ ok: false, error: 'The app icon could not be saved.' });
    expect(readFileSync(other, 'utf8')).toBe('untouched');
  });
});

describe('the app icon on a hosted studio', () => {
  it('never asks the host at the upload, whatever it would answer', async () => {
    const root = product();
    const bytes = png(1024, 1024, 2000);
    const save = vi.fn<HostSave>(async () => ({ status: 'not_saved', code: 'no_seat' }));
    const f = await serve(root, owner, save);
    expect((await upload(f, bytes)).status).toBe(202);
    expect(readFileSync(icon(root)).equals(bytes)).toBe(true);
    expect((await f.state()).appIcon).toEqual({ bytes: 2000, fingerprint: contentHash(bytes) });
    expect((await upload(f, jpeg)).status).toBe(400);
    expect(save).not.toHaveBeenCalled();
  });

  it('refuses a viewer without the build right, but shows the icon to one who reads runs', async () => {
    const root = product();
    const viewer: Viewer = { name: 'Reader', role: 'viewer', rights: ['read:runs'], own: false };
    const save = vi.fn<HostSave>(async () => ({ status: 'saved', receipt: 'x' }));
    const f = await serve(root, viewer, save);
    expect((await upload(f, png())).status).toBe(403);
    expect(existsSync(icon(root))).toBe(false);
    expect(save).not.toHaveBeenCalled();
    writeFileSync(icon(root), png());
    expect((await f.call('/api/brand/icon')).status).toBe(200);
    const blind = await serve(root, { ...viewer, rights: ['comment'] });
    expect((await blind.call('/api/brand/icon')).status).toBe(403);
  });

  it('answers 401 to a visitor who is not signed in', async () => {
    const root = product();
    const f = await serve(root, null);
    expect((await upload(f, png())).status).toBe(401);
    expect((await f.call('/api/brand/icon')).status).toBe(401);
    expect(existsSync(icon(root))).toBe(false);
  });
});

it('registers the read and the write with their rights', () => {
  expect(appIconRoutes('x').map((r) => `${r.method} ${r.path} ${r.right}`)).toEqual([
    'GET /api/brand/icon read:runs',
    'POST /api/brand/icon build',
  ]);
});
