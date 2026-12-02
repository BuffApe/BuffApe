import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { create } from './commands/create.ts';
import { portFree, portText, productPorts, selectBlock } from './commands/create-block.ts';
import { createTranslator } from './commands/create-steps.ts';

vi.mock('node:child_process', () => ({
  spawnSync: vi.fn(() => ({ status: 0, stdout: '', stderr: '' })),
}));

const dirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = 0;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function setup() {
  const cwd = mkdtempSync(join(tmpdir(), 'ape-create-block-'));
  dirs.push(cwd);
  vi.spyOn(process, 'cwd').mockReturnValue(cwd);
  const output = vi.spyOn(console, 'log').mockImplementation(() => {});
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  return { cwd, output, error };
}

describe('ape create port blocks', () => {
  it.each(['en', 'es'])(
    'prints plain ports in success and refusal output in %s',
    async (locale) => {
      const resolvedOptions = Intl.NumberFormat.prototype.resolvedOptions;
      vi.spyOn(Intl.NumberFormat.prototype, 'resolvedOptions').mockImplementation(function (
        this: Intl.NumberFormat,
      ) {
        return { ...resolvedOptions.call(this), locale };
      });
      const { output } = setup();
      await create('demo', { block: '49' }, undefined, async () => true);
      const prefix =
        locale === 'en' ? 'Ports: API 4900, admin 4901' : 'Puertos: API 4900, administración 4901';
      expect(
        output.mock.calls.map(([line]) => String(line)).some((line) => line.startsWith(prefix)),
      ).toBe(true);
      expect(output.mock.calls.flat().join('\n')).toContain(
        locale === 'es' ? 'estudio 4910' : 'studio 4910',
      );
      expect(readFileSync(join(process.cwd(), 'demo', 'README.md'), 'utf8')).toContain(
        locale === 'es'
          ? 'pnpm ape ui    # estudio en http://127.0.0.1:4910'
          : 'pnpm ape ui    # studio on http://127.0.0.1:4910',
      );
      const refused = create(
        'occupied',
        { block: '49' },
        undefined,
        async (port) => ![4900, 4901].includes(port),
      );
      await expect(refused).rejects.toMatchObject({
        exitCode: 1,
        message: expect.stringContaining(
          locale === 'en' ? 'Ports 4900 and 4901' : 'Los puertos 4900 y 4901',
        ),
      });
      expect(portText(14900, locale)).toBe('14900');
    },
    30_000,
  );

  it.each([{}, { here: true }, { extension: true }, { standalone: true }])(
    'skips occupied 44 for %j and reports only the selected block in JSON',
    async (options) => {
      const { cwd, output, error } = setup();
      const check = vi.fn(async (port: number) => port !== 4490);
      await create('demo', { ...options, json: true }, undefined, check);
      expect(process.exitCode).toBe(0);
      expect(output).toHaveBeenCalledOnce();
      expect(error).not.toHaveBeenCalled();
      expect(JSON.parse(String(output.mock.calls[0]?.[0]))).toMatchObject({
        block: '45',
        ports: { api: 4500, rustfs: 4590 },
      });
      const root = options.here ? cwd : join(cwd, 'demo');
      const env = readFileSync(join(root, '.env.example'), 'utf8');
      expect(env).toContain('APE_API_PORT=4500');
      expect(env).toContain('APE_API_URL=http://127.0.0.1:4500');
      expect(env).toContain('APE_ADMIN_URL=http://127.0.0.1:4501');
      expect(env).toContain('APE_APP_URL=http://127.0.0.1:4502');
      expect(check.mock.calls.map(([port]) => port)).toEqual([
        4400, 4401, 4402, 4410, 4432, 4479, 4490, 4500, 4501, 4502, 4510, 4532, 4579, 4590,
      ]);
    },
    30_000,
  );

  it('distinguishes Commander defaults from explicit --block 44 and announces a skipped default', async () => {
    const { output } = setup();
    const command = new Command().option('--block <digits>', '', '44').parse([], { from: 'user' });
    const check = async (port: number) => port !== 4400;
    await create('demo', command.opts(), command, check);
    expect(output).toHaveBeenCalledWith(
      'Block 44 is in use or claimed by another product on this computer; using 45.',
    );
    command.parse(['--block', '44'], { from: 'user' });
    await expect(create('other', command.opts(), command, check)).rejects.toMatchObject({
      exitCode: 1,
      message: expect.stringContaining('--block 45 is free'),
    });
  });

  it('refuses an explicit taken block, names every taken port and suggests the first free block', async () => {
    const { cwd, output } = setup();
    await create(
      'demo',
      { block: '44', json: true },
      undefined,
      async (port) => ![4400, 4401, 4590].includes(port),
    );
    expect(process.exitCode).toBe(1);
    expect(output).toHaveBeenCalledOnce();
    expect(JSON.parse(String(output.mock.calls[0]?.[0]))).toEqual({
      created: null,
      error:
        'Ports 4400 and 4401 are in use on this computer. Pick another block: --block 46 is free.',
    });
    expect(existsSync(join(cwd, 'demo'))).toBe(false);
  });

  it.each([undefined, '44'])(
    'refuses plainly without writing when every block is taken (%s)',
    async (block) => {
      const { cwd, output } = setup();
      const before = readdirSync(cwd);
      const check = vi.fn(async () => false);
      await create('demo', { here: true, json: true, block }, undefined, check);
      expect(process.exitCode).toBe(1);
      expect(JSON.parse(String(output.mock.calls[0]?.[0]))).toMatchObject({
        created: null,
        error: expect.stringContaining('No free port block from 44 to 64'),
      });
      expect(readdirSync(cwd)).toEqual(before);
      expect(check).toHaveBeenCalledTimes(21 * 7);
    },
  );

  it.each(['10', '48', '64'])(
    'uses an explicit free block %s and checks only its seven ports',
    async (block) => {
      const { output } = setup();
      const check = vi.fn(async () => true);
      await create('demo', { block, json: true }, undefined, check);
      expect(JSON.parse(String(output.mock.calls[0]?.[0])).block).toBe(block);
      expect(check.mock.calls).toEqual(Object.values(productPorts(block)).map((port) => [port]));
    },
    30_000,
  );

  it('reaches 64 without probing 65', async () => {
    const check = vi.fn(async (port: number) => port >= 6400);
    expect(await selectBlock(undefined, check)).toBe('64');
    expect(check).toHaveBeenCalledTimes(21 * 7);
    expect(Math.max(...check.mock.calls.map(([port]) => port))).toBe(6490);
  });

  it('keeps the existing two-digit 10–64 validation before probing', async () => {
    setup();
    const check = vi.fn(async () => true);
    for (const block of ['09', '65', '044', '44junk'])
      await expect(create('demo', { block }, undefined, check)).rejects.toMatchObject({
        exitCode: 1,
      });
    expect(check).not.toHaveBeenCalled();
  });

  it('lists exactly the template ports in one place', () => {
    const root = new URL('../templates/product/', import.meta.url);
    const sources = [
      'infra/docker/compose.yml',
      '.env.example',
      'apps/admin/vite.config.ts',
      'apps/app/src/shell.ts',
    ];
    const ports = sources.flatMap((source) =>
      [
        ...readFileSync(fileURLToPath(new URL(source, root)), 'utf8').matchAll(
          /\{\{block\}\}(\d{2})/g,
        ),
      ].map((match) => 4400 + Number(match[1])),
    );
    const readme = readFileSync(fileURLToPath(new URL('README.md', root)), 'utf8');
    expect(readme).toContain('pnpm ape ui    # {{studioAddress}}');
    expect([...new Set([...ports, productPorts('44').studio])].sort()).toEqual(
      Object.values(productPorts('44')).sort(),
    );
  });

  it('has English and Spanish port messages', () => {
    for (const locale of ['en', 'es']) {
      expect(createTranslator.t(locale, 'create.freeBlock', { block: '45' })).toContain(
        '--block 45',
      );
      expect(createTranslator.t(locale, 'create.skippedBlock', { block: '45' })).toContain('45');
      expect(createTranslator.t(locale, 'create.noFreeBlock')).toContain('64');
    }
    expect(createTranslator.t('es', 'create.portsTaken', { ports: '4400', hint: '45' })).toBe(
      'Los puertos 4400 están en uso en este equipo. 45',
    );
  });

  it('really probes a port held by this test, using its block arithmetic, and releases free probes', async () => {
    const held = createServer();
    await new Promise<void>((resolve, reject) => {
      held.once('error', reject);
      held.listen({ port: 0, host: '0.0.0.0' }, resolve);
    });
    const address = held.address();
    if (!address || typeof address === 'string') throw new Error('No test port');
    const { port } = address;
    const block = String(Math.floor(port / 100));
    const probePort = productPorts(block).api + (port % 100);
    try {
      expect(probePort).toBe(port);
      expect(await portFree(probePort)).toBe(false);
    } finally {
      await new Promise<void>((resolve) => held.close(() => resolve()));
    }
    expect(await portFree(probePort)).toBe(true);
    expect(await portFree(probePort)).toBe(true);
  });
});
