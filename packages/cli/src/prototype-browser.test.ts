// The browser entry point and snapshot command, against a small local product.
import { execFileSync } from 'node:child_process';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { themes } from '@buffcore/tokens';
import { chromium } from 'playwright-core';
import { describe, expect, it, vi } from 'vitest';
import {
  browserSession,
  INSTALL_BROWSER,
  launchBrowser,
  openPage,
  openScene,
  pageOptions,
} from './commands/prototype/browser.ts';
import { snapshot } from './commands/prototype/snapshot-command.ts';
import { browserFixture, chromiumInstalled } from './test/prototype-browser.ts';

/** The product `ape prototype snapshot` runs in, and its development servers' addresses. */
const product = { root: '', env: { APE_ENV: 'development', APE_APP_URL: '', APE_ADMIN_URL: '' } };
vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  findRoot: () => product.root,
  loadEnv: () => product.env,
}));

describe('the page a scene is opened in', () => {
  it('has the frame’s size, UTC times and reduced motion', () => {
    expect(pageOptions({ width: 390, height: 844 })).toEqual({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 1,
      timezoneId: 'UTC',
      reducedMotion: 'reduce',
    });
  });
});

describe('installing the browser', () => {
  it('caps Chromium startup, including a relaunch during recovery, at 30 seconds', async () => {
    const launch = vi.spyOn(chromium, 'launch').mockRejectedValue(new Error('fixture launch'));
    try {
      const session = browserSession();
      await expect(session.get()).rejects.toThrow('fixture launch');
      await expect(session.close()).resolves.toBeUndefined();
      expect(launch).toHaveBeenCalledWith(expect.objectContaining({ timeout: 30_000 }));
    } finally {
      launch.mockRestore();
    }
  });

  it('is one command a product can run: the CLI’s playwright-core, named in the prototype skill', async () => {
    const cli = JSON.parse(await readFile(join(import.meta.dirname, '..', 'package.json'), 'utf8'));
    expect(INSTALL_BROWSER).toBe(
      `pnpm dlx playwright-core@${cli.dependencies['playwright-core']} install chromium-headless-shell`,
    );
    const skill = join(import.meta.dirname, '..', '..', '..', '.claude', 'skills', 'ape-prototype');
    expect(await readFile(join(skill, 'SKILL.md'), 'utf8')).toContain(`\`${INSTALL_BROWSER}\``);
  });
});

describe.skipIf(!chromiumInstalled)('the snapshot command in Chromium', () => {
  const site = browserFixture();

  it('ape prototype snapshot: one scene alone, every scene, then the screenshots made again', async () => {
    product.env.APE_APP_URL = site.url;
    product.env.APE_ADMIN_URL = product.env.APE_APP_URL;
    product.root = join(site.dir, 'product');
    const at = (...path: string[]) => join(product.root, ...path);
    await mkdir(at('prototype', 'data'), { recursive: true });
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.test', ...args], {
        cwd: product.root,
        encoding: 'utf8',
      }).trim();
    git('init', '-q');
    await writeFile(at('.gitignore'), 'prototype/snapshots/**/*.png\n');
    await writeFile(
      at('buffcore.config.ts'),
      "export default { name: 'demo', locales: ['en'] };\n",
    );
    const scene = (key: string) =>
      `{ key: '${key}', title: '${key}', surface: 'app', frame: 'phone', view: 'V', props: {} }`;
    await writeFile(
      at('prototype', 'scenes.ts'),
      `export default { scenes: [${scene('settings')}, ${scene('home')}], flows: [] };\n`,
    );
    await writeFile(at('prototype', 'data', 'notes.ts'), "export const notes = [{ id: 'n1' }];\n");
    git('add', '.');
    git('commit', '-q', '-m', 'start');
    const commit = git('rev-parse', '--short', 'HEAD');
    const folder = at('prototype', 'snapshots', commit);

    /** What a command printed on stdout as JSON, and its exit code. */
    const run = async (flags: Parameters<typeof snapshot>[0]) => {
      const written: string[] = [];
      const write = vi
        .spyOn(process.stdout, 'write')
        .mockImplementation((chunk: string | Uint8Array) => written.push(String(chunk)) > 0);
      const progress = vi.spyOn(console, 'error').mockImplementation(() => {});
      await snapshot({ ...flags, json: true }).finally(() => {
        write.mockRestore();
        progress.mockRestore();
      });
      const code = Number(process.exitCode ?? 0);
      process.exitCode = undefined;
      return { out: JSON.parse(written.join('')), code };
    };

    // One scene: only its screenshots; the page's faint text fails a check (exit 1).
    const one = await run({ scene: 'home' });
    expect(one.code).toBe(1);
    expect(one.out).toMatchObject({
      ok: false,
      folder: `prototype/snapshots/${commit}`,
      commit,
      scene: 'home',
      remade: false,
      screenshots: 3,
    });
    expect((await readdir(folder)).sort()).toEqual([
      'data.json',
      'home.neutral.dark.png',
      'home.neutral.png',
      'home.soft.png',
      'report.json',
    ]);
    const report = JSON.parse(await readFile(join(folder, 'report.json'), 'utf8'));
    expect(report.scene).toBe('home');
    expect(await run({ scene: 'nope' })).toMatchObject({
      out: {
        ok: false,
        diagnostics: {
          findings: [
            { path: 'prototype/scenes.ts', line: 1, message: 'No scene matches pattern "nope".' },
          ],
          total: 1,
        },
      },
      code: 2,
    });

    // Every scene, then commit: git keeps the report and the data model, not the screenshots.
    const all = await run({ pages: 1 });
    expect(all.out).toMatchObject({ scene: null, screenshots: 6 });
    // One scene again after every scene: only its entries and screenshots change.
    const before = JSON.parse(await readFile(join(folder, 'report.json'), 'utf8'));
    expect((await run({ scene: 'home' })).out).toMatchObject({ scene: 'home', screenshots: 3 });
    const after = JSON.parse(await readFile(join(folder, 'report.json'), 'utf8'));
    expect(after.scene).toBe('home');
    expect(after.partialReason).toContain('snapshot inputs changed or could not be verified');
    expect(after.scenes.map((s: { key: string }) => s.key)).toEqual(['settings', 'home']);
    expect(after.scenes[0]).toEqual(before.scenes[0]);
    expect((await readdir(folder)).filter((f) => f.endsWith('.png'))).toHaveLength(6);
    expect(JSON.parse(await readFile(join(folder, 'data.json'), 'utf8')).records).toHaveLength(1);
    git('add', '.');
    git('commit', '-q', '-m', 'snapshot');
    expect(git('ls-files', 'prototype/snapshots').split('\n')).toEqual([
      `prototype/snapshots/${commit}/data.json`,
      `prototype/snapshots/${commit}/report.json`,
    ]);

    // On another computer: no screenshots. --remake makes them again, and only them.
    const pngs = (await readdir(folder)).filter((f) => f.endsWith('.png'));
    for (const png of pngs) await rm(join(folder, png));
    const remade = await run({ remake: true });
    expect(remade).toEqual({
      out: {
        ok: true,
        folder: `prototype/snapshots/${commit}`,
        commit,
        scene: null,
        remade: true,
        seconds: expect.any(Number),
        screenshots: 6,
        problems: [],
      },
      code: 0,
    });
    expect((await readdir(folder)).filter((f) => f.endsWith('.png')).sort()).toEqual(pngs.sort());
    expect(git('status', '--porcelain')).toBe('');

    await mkdir(at('design'));
    const font = { ...themes.neutral.font, body: ['Inter'] };
    await writeFile(
      at('design', 'theme.ts'),
      `export const theme = ${JSON.stringify({ ...themes.neutral, key: 'missing', font })};`,
    );
    const missing = await run({ scene: 'home' });
    expect(missing.code).toBe(1);
    expect(
      missing.out.diagnostics.findings.map((finding: { message: string }) => finding.message),
    ).toEqual(['Faint']);
    const advised = JSON.parse(
      await readFile(at('prototype', 'snapshots', missing.out.commit, 'report.json'), 'utf8'),
    );
    expect(advised.hints).toContainEqual(
      expect.objectContaining({
        scene: 'home',
        detail: expect.stringMatching(
          /^Hint to review: scene "home" renders "Faint" in "[^"]+" instead of "Inter"\.$/,
        ),
      }),
    );
  }, 240_000);

  it('waits for an app scene framed in a console scene, in its own language', async () => {
    const browser = await launchBrowser();
    try {
      const page = await openPage(browser, { width: 800, height: 600 });
      await openScene(page, `${site.url}/console`, 'en');
      const app = page.frames().find((f) => f.url().includes('/_scene'));
      expect(await app?.evaluate(() => document.getElementById('root')?.textContent)).toBe(
        'Dibujada',
      );
    } finally {
      await browser.close();
    }
  }, 60_000);

  it('waits for an app scene framed below the fold from another origin, which Chromium does not paint', async () => {
    const serve = async (html: string) => {
      const server = createServer((_, response) => response.end(html));
      await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
      return { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
    };
    const app = await serve(
      '<!doctype html><html lang="es"><body><div id="root"><p>Abajo</p></div></body></html>',
    );
    const admin = await serve(`<!doctype html><html lang="en"><body style="margin:0">
<div id="root"><div style="height:2000px"></div>
<iframe src="${app.url}/_scene?key=below&locale=es" title="App"></iframe></div></body></html>`);
    const browser = await launchBrowser();
    try {
      const page = await openPage(browser, { width: 800, height: 600 });
      const opened = openScene(page, `${admin.url}/_scene?key=console`, 'en').then(() => 'drawn');
      expect(await Promise.race([opened, delay(15_000, 'still waiting', { ref: false })])).toBe(
        'drawn',
      );
      const frame = page.frames().find((f) => f.url().startsWith(app.url));
      // The case this covers: the framed scene runs no animation frames while it is off screen.
      const painted = await frame?.evaluate(
        () =>
          new Promise((done) => {
            requestAnimationFrame(() => done('painted'));
            setTimeout(() => done('not painted'), 500);
          }),
      );
      expect(painted).toBe('not painted');
    } finally {
      await browser.close();
      app.server.close();
      admin.server.close();
    }
  }, 60_000);
});
