import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as shutdown from './commands/ui/chat/shutdown.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import { ui } from './commands/ui/index.ts';
import * as productPlan from './commands/ui/product-plan.ts';
import { Runner } from './commands/ui/runner.ts';
import * as server from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import * as project from './project.ts';

vi.mock('./commands/ui/chat/turn.ts', () => ({
  ChatEngine: vi.fn(
    class {
      stopAll() {}
      shutdown() {}
    },
  ),
}));
vi.mock('./commands/ui/runner.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./commands/ui/runner.ts')>()),
  Runner: vi.fn(
    class {
      all() {
        return [];
      }
    },
  ),
}));
vi.mock('./commands/ui/chat/routes.ts', () => ({ chatRoutes: () => [] }));
vi.mock('./commands/ui/studio-routes.ts', () => ({ studioRoutes: () => [] }));
vi.mock('./commands/ui/studio-state.ts', () => ({ studioState: () => ({}) }));

const folders: string[] = [];
beforeEach(() => {
  vi.stubEnv('APE_ENV', undefined);
  vi.stubEnv('APE_API_PORT', undefined);
  vi.stubEnv('APE_API_URL', undefined);
  vi.stubEnv('APE_ADMIN_URL', undefined);
  vi.stubEnv('APE_APP_URL', undefined);
  vi.stubEnv('DATABASE_URL', 'postgres://u:p@127.0.0.1:4332/db');
  vi.stubEnv('REDIS_URL', 'redis://127.0.0.1:4379');
  vi.stubEnv('APE_AUTH_SECRET', 'x'.repeat(32));
  vi.stubEnv('APE_ENCRYPTION_KEY', Buffer.alloc(32, 1).toString('base64'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  for (const root of folders.splice(0)) rmSync(root, { recursive: true, force: true });
});

async function start(lang: 'en' | 'es') {
  const base = resolve('.ape/u18-code-print-tests');
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, 'case-'));
  folders.push(root);
  mkdirSync(join(root, '.ape'));
  vi.useFakeTimers();
  vi.spyOn(project, 'findRoot').mockReturnValue(root);
  vi.spyOn(project, 'loadProduct').mockResolvedValue({ name: 'Test' } as Awaited<
    ReturnType<typeof project.loadProduct>
  >);
  vi.spyOn(productPlan, 'readProductPlan').mockResolvedValue({
    changes: [],
    seeds: [],
    prototypeHome: false,
  });
  vi.spyOn(shutdown, 'installShutdown').mockImplementation(() => {});
  vi.spyOn(Stack.prototype, 'check').mockResolvedValue();
  const create = vi.spyOn(server, 'createUiServer').mockReturnValue(new EventEmitter() as Server);
  vi.spyOn(server, 'listenLocal').mockResolvedValue(7710);
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const env = { ...process.env };
  await ui({ open: false, lang });
  const lines = log.mock.calls.map((args) => args.join(' '));
  // The code is on the second line only: the first line's random ?token= can contain a match.
  const text = /[2-9A-HJ-NP-Z]{3}-[2-9A-HJ-NP-Z]{3}/.exec(lines[1] ?? '')?.[0];
  expect(text).toBeTruthy();
  return { root, env, lines, text: text as string, code: create.mock.calls[0]?.[0].code, log };
}

describe('the terminal is the only place the studio prints its code', () => {
  it.each(['en', 'es'] as const)(
    'prints the approved %s line once beside the address, without passing the secret to children or disk',
    async (lang) => {
      vi.stubEnv('LANG', lang === 'en' ? 'es_ES.UTF-8' : 'en_US.UTF-8');
      const f = await start(lang);
      expect(f.lines).toHaveLength(2);
      expect(f.lines[0]).toContain('http://127.0.0.1:7710/?token=');
      expect(f.lines[1]).toBe(
        lang === 'en'
          ? `A tab still open from before? Type this code in that tab: ${f.text} (works once, for 5 minutes)`
          : `¿Sigue abierta una pestaña de antes? Escribe este código en esa pestaña: ${f.text} (sirve una vez, durante 5 minutos)`,
      );
      f.code?.print(() => {
        throw new Error('printed twice');
      });
      expect(f.log).toHaveBeenCalledTimes(2);
      expect(process.env).toEqual(f.env);
      const calls = [vi.mocked(ChatEngine).mock.calls, vi.mocked(Runner).mock.calls];
      expect(vi.mocked(ChatEngine).mock.calls[0]?.[1]?.environment).toEqual(f.env);
      for (const value of [calls, process.env]) {
        expect(JSON.stringify(value)).not.toContain(f.text);
        expect(JSON.stringify(value)).not.toContain(f.text.replace('-', ''));
      }
      expect(readdirSync(join(f.root, '.ape'))).toEqual([]);
      expect(readdirSync(f.root)).toEqual(['.ape']);
    },
  );

  it('uses IPv4 loopback for the development stack when no addresses are set', async () => {
    await start('en');
    expect(vi.mocked(server.createUiServer).mock.calls[0]?.[0].stack.info()).toMatchObject({
      api: 'http://127.0.0.1:4300',
      admin: 'http://127.0.0.1:4301',
      app: 'http://127.0.0.1:4302',
    });
  });

  it('keeps development stack addresses supplied by the product', async () => {
    const urls = {
      api: 'http://localhost:4700',
      admin: 'http://[::1]:4701',
      app: 'https://app.example.test:4702',
    };
    vi.stubEnv('APE_API_URL', urls.api);
    vi.stubEnv('APE_ADMIN_URL', urls.admin);
    vi.stubEnv('APE_APP_URL', urls.app);
    await start('en');
    expect(vi.mocked(server.createUiServer).mock.calls[0]?.[0].stack.info()).toMatchObject(urls);
  });

  it.each(['used', 'killed'] as const)(
    'announces %s once, without the code, in the selected language',
    async (event) => {
      const f = await start('es');
      if (event === 'used') expect(f.code?.redeem(f.text)).toBe(true);
      else for (let i = 0; i < 5; i++) expect(f.code?.redeem('wrong')).toBe(false);
      expect(f.code?.redeem(f.text)).toBe(false);
      const notice = f.log.mock.calls[2]?.[0];
      expect(f.log).toHaveBeenCalledTimes(3);
      expect(notice).toMatch(event === 'used' ? /Se usó el código/ : /Cinco intentos fallidos/);
      expect(notice).not.toContain(f.text);
    },
  );
});
