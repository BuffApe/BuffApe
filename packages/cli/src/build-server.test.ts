import childProcess, { spawnSync } from 'node:child_process';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { Command } from 'commander';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addBuildCommand, build } from './commands/build/index.ts';
import type { Runner } from './commands/build/runner.ts';
import * as server from './commands/build/server.ts';
import type { Local } from './commands/server/build.ts';
import { deploy, imagePlan } from './commands/server/deploy.ts';
import { deployLocal } from './commands/server/deploy-local.ts';
import { dockerfile, WEB_API_URL } from './commands/server/image.ts';
import { configIdScript, type ImageReader, imageIdOf } from './commands/server/image-id.ts';
import { StepFailed } from './commands/server/ssh.ts';

const SHA = 'a'.repeat(40);
const ID = `sha256:${'b'.repeat(64)}`;
const CONTAINER_ID = `sha256:${'c'.repeat(64)}`;
let workspace = '';
let root = '';

function file(path: string, text: string) {
  const target = join(workspace, path);
  mkdirSync(join(target, '..'), { recursive: true });
  writeFileSync(target, text);
}

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), 'ape-build-server-'));
  root = join(workspace, 'products/shop');
  file('package.json', JSON.stringify({ name: 'workspace', packageManager: 'pnpm@9.15.4' }));
  file('pnpm-lock.yaml', '');
  const pkg = (dir: string, json: object) =>
    file(`products/shop/${dir}package.json`, JSON.stringify(json));
  pkg('', { name: 'shop' });
  pkg('apps/api/', { name: 'shop-api', dependencies: { '@buffcore/cli': '0.6.0' } });
  pkg('apps/admin/', { name: 'shop-admin' });
  pkg('apps/app/', { name: 'shop-app' });
  file('products/shop/services/counter/Dockerfile', 'FROM scratch\n');
  file(
    'products/shop/buffcore.config.ts',
    `export default { name: 'shop', processes: [
      { name: 'worker', entry: 'src/worker.ts' },
      { name: 'counter', build: 'services/counter', port: 6810 },
      { name: 'cache', image: 'cache:1@sha256:${'d'.repeat(64)}' }
    ] };`,
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
  rmSync(workspace, { recursive: true, force: true });
});

/** The same Local as deploy's tests; every operation, including a forbidden send, is recorded. */
function fake(changed = false) {
  const calls: string[] = [];
  const here: Local = {
    commit: vi.fn(() => ({ sha: SHA, changed })),
    build: vi.fn(async () => {
      calls.push('docker build product');
    }),
    buildFolder: vi.fn(async () => {
      calls.push('docker build container');
    }),
    save: vi.fn(() => {
      calls.push('docker save');
      return Readable.from(['image']);
    }),
  };
  const run = vi.fn<Runner>((command) => {
    calls.push(command);
    if (command === 'docker info --format "{{.ServerVersion}}"')
      return { code: 0, stdout: '29.8.1\n' };
    throw new Error(`Unexpected tool call: ${command}`);
  });
  const readImage = vi.fn<ImageReader>((args) => {
    calls.push(`docker ${args.join(' ')}`);
    const id = args[2] === `shop:${SHA}` ? ID : CONTAINER_ID;
    return JSON.stringify([{ Id: id }]);
  });
  return { calls, here, run, readImage, deps: { root, local: here, run, readImage, log: vi.fn() } };
}

function output() {
  return {
    stdout: vi.spyOn(console, 'log').mockImplementation(() => {}),
    stderr: vi.spyOn(console, 'error').mockImplementation(() => {}),
  };
}

describe('ape build server', () => {
  it('uses deploy’s exact image plan and build arguments, with commit tags and no shipping', async () => {
    const release = fake();
    const shipped = fake();
    const result = await server.buildServer({ json: true }, release.deps);
    const deployed = await deploy(
      'ape@192.0.2.10',
      { json: true },
      {
        ...shipped.deps,
        checks: async () => {},
        read: () => async (_command, script) => {
          shipped.calls.push('ssh read');
          return script.includes('docker image inspect')
            ? ID
            : 'api=https://192.0.2.10\napp=https://192.0.2.10:8443\narch=amd64\ninternal=yes\nweb=yes\n';
        },
        remote: () => async () => {
          shipped.calls.push('ssh run');
        },
      },
    );
    expect(deployed.result).toBe('deployed');
    const docker = dockerfile(imagePlan(root, workspace, { name: 'shop', commit: SHA }));
    expect(release.here.build).toHaveBeenCalledExactlyOnceWith(
      workspace,
      SHA,
      docker.text,
      `shop:${SHA}`,
      'linux/amd64',
      true,
    );
    expect(shipped.here.build).toHaveBeenCalledExactlyOnceWith(
      workspace,
      SHA,
      docker.text,
      `shop:${docker.source}`,
      'linux/amd64',
      true,
    );
    const folder = join('products', 'shop', 'services', 'counter');
    const options = {
      platform: 'linux/amd64',
      labels: { 'ape.product': 'shop', 'ape.source': docker.source },
      toStderr: true,
    };
    expect(release.here.buildFolder).toHaveBeenCalledExactlyOnceWith(
      workspace,
      SHA,
      folder,
      `shop-counter:${SHA}`,
      options,
    );
    expect(shipped.here.buildFolder).toHaveBeenCalledExactlyOnceWith(
      workspace,
      SHA,
      folder,
      `shop-counter:${docker.source}`,
      options,
    );
    expect(docker.text).toContain(`EXPO_PUBLIC_API_URL=${WEB_API_URL}`);
    expect(result).toEqual({
      image: `shop:${SHA}`,
      id: ID,
      commit: SHA,
      containers: [{ name: 'counter', image: `shop-counter:${SHA}`, id: CONTAINER_ID }],
      systemPackages: {},
    });
    expect(release.here.save).not.toHaveBeenCalled();
    expect(release.calls).toHaveLength(5);
    expect(release.calls.join('\n')).not.toMatch(/ssh|push|registry|save|load/);
  });

  it('passes --platform to both product and container builds', async () => {
    const f = fake();
    await server.buildServer({ platform: 'linux/arm64' }, f.deps);
    expect(f.here.build).toHaveBeenCalledWith(
      workspace,
      SHA,
      expect.any(String),
      `shop:${SHA}`,
      'linux/arm64',
      false,
    );
    expect(f.here.buildFolder).toHaveBeenCalledWith(
      workspace,
      SHA,
      expect.any(String),
      `shop-counter:${SHA}`,
      expect.objectContaining({ platform: 'linux/arm64', toStderr: false }),
    );
  });

  it('prints exactly the JSON line, keeping progress on stderr', async () => {
    const f = fake();
    const { stdout, stderr } = output();
    await server.buildServerAction({ json: true }, { ...f.deps, log: undefined });
    expect(process.exitCode).toBe(0);
    expect(stdout.mock.calls).toEqual([
      [
        JSON.stringify({
          ok: true,
          image: `shop:${SHA}`,
          id: ID,
          commit: SHA,
          containers: [{ name: 'counter', image: `shop-counter:${SHA}`, id: CONTAINER_ID }],
          systemPackages: {},
        }),
      ],
    ]);
    expect(stderr.mock.calls).toEqual([['Building the image...'], ["Building counter's image..."]]);
  });

  it('prints each image and its ID for a person', async () => {
    const f = fake();
    const { stdout } = output();
    await server.buildServerAction({}, f.deps);
    expect(process.exitCode).toBe(0);
    expect(stdout.mock.calls).toEqual([
      [`Built shop:${SHA}: ${ID}`],
      [`Built shop-counter:${SHA}: ${CONTAINER_ID}`],
    ]);
  });

  it('returns an empty containers list when only Node processes or pinned images are declared', async () => {
    file('products/shop/buffcore.config.ts', "export default { name: 'shop', processes: [] };");
    const f = fake();
    expect(await server.buildServer({}, f.deps)).toEqual({
      image: `shop:${SHA}`,
      id: ID,
      commit: SHA,
      containers: [],
      systemPackages: {},
    });
    expect(f.here.buildFolder).not.toHaveBeenCalled();
  });

  it('refuses uncommitted tracked changes with deploy’s warning and exit 2', async () => {
    const f = fake(true);
    const { stdout, stderr } = output();
    await server.buildServerAction({ json: true }, f.deps);
    expect(process.exitCode).toBe(2);
    expect(stdout.mock.calls).toEqual([
      [
        JSON.stringify({
          ok: false,
          error: 'Files changed since that commit stay here: deploy ships commits only.',
        }),
      ],
    ]);
    expect(stderr).not.toHaveBeenCalled();
    expect(f.calls).toEqual([]);
  });

  it.each([1, null])('refuses unavailable Docker (status %s) with exit 2', async (code) => {
    const f = fake();
    f.run.mockReturnValue({ code, stdout: '' });
    const { stderr } = output();
    await server.buildServerAction({}, f.deps);
    expect(process.exitCode).toBe(2);
    expect(stderr).toHaveBeenCalledWith(expect.stringMatching(/^Docker isn't running/));
    expect(f.here.build).not.toHaveBeenCalled();
    expect(f.here.save).not.toHaveBeenCalled();
  });

  it('refuses a folder outside a product with exit 2', async () => {
    const f = fake();
    output();
    await server.buildServerAction({}, { ...f.deps, root: workspace });
    expect(process.exitCode).toBe(2);
    expect(f.here.commit).not.toHaveBeenCalled();
    expect(f.calls).toEqual([]);
  });

  it('refuses a product name that deploy would reject', async () => {
    file('products/shop/buffcore.config.ts', "export default { name: 'Shop;whoami' };");
    const f = fake();
    const { stderr } = output();
    await server.buildServerAction({}, f.deps);
    expect(process.exitCode).toBe(2);
    expect(stderr).toHaveBeenCalledWith('Shop;whoami is not a name setup took.');
    expect(f.calls).toEqual([]);
  });

  it.each(['build', 'buildFolder'] as const)(
    'exits 1 when %s fails, sending nothing',
    async (method) => {
      const f = fake();
      vi.mocked(f.here[method]).mockRejectedValueOnce(new Error('Docker build failed'));
      const { stdout, stderr } = output();
      await server.buildServerAction({ json: true }, f.deps);
      expect(process.exitCode).toBe(1);
      expect(stdout.mock.calls).toEqual([
        [JSON.stringify({ ok: false, error: 'Docker build failed' })],
      ]);
      expect(stderr).not.toHaveBeenCalled();
      expect(f.here.save).not.toHaveBeenCalled();
      expect(f.calls).toEqual(
        method === 'build'
          ? [expect.stringMatching(/^docker info/)]
          : [expect.stringMatching(/^docker info/), 'docker build product'],
      );
    },
  );

  it.each([
    { code: 1, stdout: ID },
    { code: 0, stdout: '' },
    { code: 0, stdout: 'not-an-id' },
  ])('exits 1 if the built image ID cannot be read (%j)', async (answer) => {
    const f = fake();
    if (answer.code !== 0) f.readImage.mockRejectedValueOnce(new Error('inspect failed'));
    else f.readImage.mockReturnValueOnce(answer.stdout);
    const { stdout, stderr } = output();
    await server.buildServerAction({ json: true }, f.deps);
    expect(process.exitCode).toBe(1);
    expect(stdout.mock.calls).toEqual([
      [
        JSON.stringify({
          ok: false,
          error: `Could not read the image ID for shop:${SHA}.`,
        }),
      ],
    ]);
    expect(stderr).not.toHaveBeenCalled();
    expect(f.here.save).not.toHaveBeenCalled();
  });

  it.each([{ local: true }, { builder: 'mac' }, { simulator: true }])(
    'refuses iOS-only flags (%j) before building',
    async (options) => {
      const f = fake();
      output();
      await server.buildServerAction(options, f.deps);
      expect(process.exitCode).toBe(2);
      expect(f.calls).toEqual([]);
    },
  );

  it('routes server and its flags through the build command', async () => {
    const action = vi.spyOn(server, 'buildServerAction').mockResolvedValue();
    const program = new Command().exitOverride();
    addBuildCommand(program);
    await program.parseAsync([
      'node',
      'ape',
      'build',
      'server',
      '--platform',
      'linux/arm64',
      '--json',
    ]);
    expect(action).toHaveBeenCalledExactlyOnceWith({ platform: 'linux/arm64', json: true });
    const command = program.commands[0];
    const help = command?.helpInformation().replace(/\s+/g, ' ');
    for (const detail of [
      "the app's web export and the admin console",
      'an APK, in Docker',
      "BuffApe's cloud",
      "Expo's build service",
      'your own Mac: --builder',
      'server',
    ])
      expect(help).toContain(detail);
    expect(command?.helpInformation()).toContain('--platform <os/arch>');
  });

  it('refuses --platform for the existing targets', async () => {
    await expect(build('web', { platform: 'linux/amd64' })).rejects.toThrow(
      '--platform is for ape build server only.',
    );
  });

  it('includes server when naming the available targets for an unknown build', async () => {
    await expect(build('unknown', {})).rejects.toThrow(
      'There is no "unknown" build: ape build web, android, ios or server.',
    );
  });
});

const MANIFEST_ID = `sha256:${'e'.repeat(64)}`;
const stores = [
  { store: 'classic', inspect: [{ Id: ID }] },
  {
    store: 'containerd',
    inspect: [
      {
        Id: MANIFEST_ID,
        Descriptor: {
          mediaType: 'application/vnd.oci.image.manifest.v1+json',
          digest: MANIFEST_ID,
        },
      },
    ],
  },
];

/** A local Docker stand-in for the generated shell: inspect fixtures and a real manifest tar. */
function shellReader(inspect: unknown, config = `blobs/sha256/${ID.slice(7)}`) {
  file('inspect.json', JSON.stringify(inspect));
  file(
    'manifest.json',
    JSON.stringify([{ Config: config, RepoTags: [`shop:${SHA}`], Layers: [] }]),
  );
  file(
    'fake-bin/docker',
    `#!/bin/sh
case "$1 $2" in
  'image inspect') node -e 'const fs = require("node:fs"); const [i] = JSON.parse(fs.readFileSync("inspect.json", "utf8")); console.log(i.Descriptor ? "containerd" : i.Id);' ;;
  'image save') tar -cf - manifest.json ;;
  *) exit 1 ;;
esac
`,
  );
  return (script: string) =>
    spawnSync('sh', ['-s'], {
      cwd: workspace,
      encoding: 'utf8',
      timeout: 10_000,
      input: `chmod +x fake-bin/docker\nexport PATH="$PWD/fake-bin:$PATH"\n${script}\n`,
    });
}

describe('portable image config digests', () => {
  it('uses classic inspect without exporting any layers', async () => {
    vi.spyOn(childProcess, 'execFileSync').mockReturnValueOnce(JSON.stringify(stores[0]?.inspect));
    const spawn = vi.spyOn(childProcess, 'spawn');
    expect(await imageIdOf('shop:built')).toBe(ID);
    expect(spawn).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'streams the local save manifest, including a failed save (%s)',
    async (fails) => {
      file('manifest.json', JSON.stringify([{ Config: `blobs/sha256/${ID.slice(7)}` }]));
      vi.spyOn(childProcess, 'execFileSync').mockReturnValueOnce(
        JSON.stringify(stores[1]?.inspect),
      );
      const spawn = childProcess.spawn;
      vi.spyOn(childProcess, 'spawn').mockImplementation(((command, args, options) => {
        if (command !== 'docker') return spawn(command, args ?? [], options ?? {});
        return fails
          ? spawn(process.execPath, ['-e', 'process.exit(1)'], {
              stdio: ['ignore', 'pipe', 'ignore'],
            })
          : spawn('tar', ['-cf', '-', 'manifest.json'], {
              cwd: workspace,
              stdio: ['ignore', 'pipe', 'ignore'],
            });
      }) as typeof spawn);
      const result = imageIdOf('shop:built');
      if (fails) await expect(result).rejects.toThrow();
      else expect(await result).toBe(ID);
      expect(childProcess.spawn).toHaveBeenCalledWith('docker', ['image', 'save', 'shop:built'], {
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      expect(childProcess.spawn).toHaveBeenCalledWith('tar', ['-xOf', '-', 'manifest.json'], {
        stdio: ['pipe', 'pipe', 'ignore'],
      });
    },
  );

  it.each(stores)(
    'builds an ID that the generated shell agrees with on $store',
    async ({ inspect }) => {
      const f = fake();
      const read = vi.fn<ImageReader>((args) =>
        JSON.stringify(
          args[1] === 'inspect' ? inspect : [{ Config: `blobs/sha256/${ID.slice(7)}` }],
        ),
      );
      const built = await server.buildServer({}, { ...f.deps, readImage: read });
      const execute = shellReader(inspect);
      const checked = execute(configIdScript(built.image));
      expect(checked.status, checked.stderr).toBe(0);
      expect(checked.stdout.trim()).toBe(ID);
      expect(built.id).toBe(ID);
    },
  );

  it.each(stores)(
    'accepts the build’s signed approval on $store, refusing another image',
    async ({ inspect }) => {
      const f = fake();
      const built = await server.buildServer(
        {},
        {
          ...f.deps,
          readImage: (args) =>
            JSON.stringify(args[1] === 'inspect' ? inspect : [{ Config: `${ID.slice(7)}.json` }]),
        },
      );
      const { privateKey, publicKey } = generateKeyPairSync('ed25519');
      const approval = JSON.stringify({
        product: 'shop',
        image: built.id,
        commit: SHA,
        expires: '2026-11-04T00:00:00Z',
      });
      const path = join(workspace, 'approval.json');
      writeFileSync(
        path,
        JSON.stringify({
          approval,
          signature: sign(null, Buffer.from(approval), privateKey).toString('base64'),
        }),
      );
      const key = Buffer.from(
        publicKey.export({ format: 'jwk' }).x as string,
        'base64url',
      ).toString('base64');
      const onServer = async (serverInspect: unknown, config?: string) => {
        const execute = shellReader(serverInspect, config);
        return deployLocal(
          built.image,
          { approval: path, json: true },
          {
            now: () => new Date('2026-11-03T00:00:00Z'),
            log: () => {},
            readPackages: () => '',
            read: async () => `api=https://192.0.2.10\narch=amd64\ndeploy_key=${key}\n`,
            run: async (_command, input) => {
              const script = String(input);
              expect(script).toContain(configIdScript(built.image));
              // Execute the real approval check only, before locks, migrations or any server writes.
              const check = script.slice(
                script.indexOf('# The image the approval names'),
                script.indexOf('# One deploy at a time'),
              );
              const result = execute(`new='${built.image}'\n${check}`);
              if (result.status !== 0) throw new StepFailed('this machine', result.status ?? 1);
            },
          },
        );
      };
      for (const target of stores) expect((await onServer(target.inspect)).result).toBe('deployed');
      const different = [{ ...inspect[0], Id: CONTAINER_ID }];
      expect((await onServer(different, `blobs/sha256/${CONTAINER_ID.slice(7)}`)).result).toBe(
        'refused',
      );
    },
  );

  it.each(['blobs/sha256/', ''])(
    'reads a saved config digest with path prefix %j',
    async (prefix) => {
      const path = prefix ? `${prefix}${ID.slice(7)}` : `${ID.slice(7)}.json`;
      const read: ImageReader = (args) =>
        JSON.stringify(args[1] === 'inspect' ? stores[1]?.inspect : [{ Config: path }]);
      expect(await imageIdOf('shop:built', read)).toBe(ID);
      const result = shellReader(stores[1]?.inspect, path)(configIdScript('shop:built'));
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout.trim()).toBe(ID);
    },
  );

  it.each([
    { entries: [] },
    { entries: [{ Config: '../../bad.json' }] },
    { entries: [{ Config: `${ID.slice(7)}.json` }, { Config: `${CONTAINER_ID.slice(7)}.json` }] },
  ])('both readers reject missing, malformed or ambiguous configs: %j', async ({ entries }) => {
    const read: ImageReader = (args) =>
      JSON.stringify(args[1] === 'inspect' ? stores[1]?.inspect : entries);
    await expect(imageIdOf('shop:built', read)).rejects.toThrow();
    const execute = shellReader(stores[1]?.inspect);
    file('manifest.json', JSON.stringify(entries));
    expect(execute(configIdScript('shop:built')).status).not.toBe(0);
  });
});
