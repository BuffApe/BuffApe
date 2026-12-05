import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Runner } from './commands/build/runner.ts';
import * as server from './commands/build/server.ts';
import type { Local } from './commands/server/build.ts';
import { deploy, imagePlan } from './commands/server/deploy.ts';
import { imageIdScript } from './commands/server/deploy-script.ts';
import { dockerfile, type ImagePlan } from './commands/server/image.ts';
import type { ImageReader } from './commands/server/image-id.ts';
import {
  imagePackages,
  type PackageReader,
  systemPackageLines,
} from './commands/server/system-packages.ts';

const SHA = 'a'.repeat(40);
const ID = `sha256:${'b'.repeat(64)}`;
const BAD = ['../x', 'a b', 'x;rm', 'OpenSSH', '-o', 'ca-certificates-', 'x.'];
let workspace = '';
let root = '';

function file(path: string, text: string) {
  const target = join(workspace, path);
  mkdirSync(join(target, '..'), { recursive: true });
  writeFileSync(target, text);
}

const config = (packages?: string[]) =>
  file(
    'products/shop/buffcore.config.ts',
    `export default { name: 'shop', processes: []${packages ? `, server: { systemPackages: ${JSON.stringify(packages)} }` : ''} };`,
  );

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), 'ape-system-packages-'));
  root = join(workspace, 'products/shop');
  file('package.json', JSON.stringify({ name: 'workspace', packageManager: 'pnpm@9.15.4' }));
  file('pnpm-lock.yaml', '');
  file('products/shop/package.json', JSON.stringify({ name: 'shop' }));
  file(
    'products/shop/apps/api/package.json',
    JSON.stringify({ name: 'shop-api', dependencies: { '@buffcore/cli': '0.6.0' } }),
  );
  file('products/shop/apps/admin/package.json', JSON.stringify({ name: 'shop-admin' }));
  config(['openssh-client', 'poppler-utils']);
});

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
  rmSync(workspace, { recursive: true, force: true });
});

function fake(failBuild = false) {
  const here: Local = {
    commit: vi.fn(() => ({ sha: SHA, changed: false })),
    build: vi.fn(async () => {
      if (failBuild) throw new Error('docker build failed (exit code 1); see above.');
    }),
    buildFolder: vi.fn(async () => {}),
    save: vi.fn(() => Readable.from(['image'])),
  };
  const run = vi.fn<Runner>(() => ({ code: 0, stdout: '29.8.1\n' }));
  const readImage = vi.fn<ImageReader>(() => JSON.stringify([{ Id: ID }]));
  const readPackages = vi.fn<PackageReader>(
    () => 'openssh-client\t1:9.2p1-2+deb12u3\npoppler-utils\t22.12.0-2+b1\n',
  );
  return {
    here,
    readImage,
    readPackages,
    deps: { root, local: here, run, readImage, readPackages, log: vi.fn() },
  };
}

const VERSIONS = { 'openssh-client': '1:9.2p1-2+deb12u3', 'poppler-utils': '22.12.0-2+b1' };

describe('the server image with system packages', () => {
  const plan = (systemPackages?: string[]) =>
    imagePlan(root, workspace, { name: 'shop', commit: SHA, systemPackages });

  it('installs them in the last stage as root, before USER node, and changes the source', () => {
    const { text, source } = dockerfile(plan(['openssh-client', 'poppler-utils']));
    const last = text.slice(text.lastIndexOf('\nFROM '));
    const install = [
      'RUN apt-get update \\',
      ' && apt-get install -y --no-install-recommends openssh-client poppler-utils \\',
    ].join('\n');
    expect(last).toContain(install);
    expect(last).toContain('    done \\\n && rm -rf /var/lib/apt/lists/*\n');
    expect(last.indexOf(install)).toBeLessThan(last.indexOf('USER node'));
    expect(text.indexOf(install)).toBe(text.lastIndexOf(install));
    expect(source).not.toBe(dockerfile(plan()).source);
    expect(source).not.toBe(dockerfile(plan(['openssh-client'])).source);
  });

  it('checks each name is installed by its exact name, in the same RUN, and labels the list', () => {
    const { text } = dockerfile(plan(['openssh-client', 'poppler-utils']));
    const run = text.slice(text.indexOf('RUN apt-get update'), text.indexOf('rm -rf /var/lib/apt'));
    expect(run).toContain('for p in openssh-client poppler-utils; do');
    expect(run).toContain(
      `[ "$(dpkg-query -W -f='\${db:Status-Status}' "$p" 2>/dev/null)" = installed ]`,
    );
    expect(run).toContain(
      '|| { echo "ape: the system package $p is not installed by that exact name" >&2; exit 1; }',
    );
    expect(text).toMatch(
      /ape\.source="[0-9a-f]{16}" ape\.system-packages="openssh-client poppler-utils"\n$/,
    );
  });

  it("keeps main's Dockerfile for no list: the same source hash as before system packages", () => {
    expect(dockerfile(plan()).source).toBe('0314c470c568ad97');
    expect(dockerfile(plan()).text).not.toContain('ape.system-packages');
  });

  it('leaves the Dockerfile byte-identical for an empty or missing list', () => {
    expect(plan([])).toEqual(plan());
    expect(dockerfile(plan([]))).toEqual(dockerfile(plan()));
    expect(dockerfile(plan()).text).not.toMatch(/apt-get|systemPackages/);
    expect(systemPackageLines([])).toBe('');
  });

  it.each(BAD)('never writes %j into the Dockerfile', (name) => {
    const bad = { ...plan(), systemPackages: [name] } as ImagePlan;
    expect(() => dockerfile(bad)).toThrow(/not a Debian package name/);
  });

  it.each(BAD)('refuses %j before building, with exit 2 and a plain sentence', async (name) => {
    config([name]);
    const f = fake();
    const stdout = vi.spyOn(console, 'log').mockImplementation(() => {});
    await server.buildServerAction({ json: true }, f.deps);
    expect(process.exitCode).toBe(2);
    const answer = JSON.parse(stdout.mock.calls[0]?.[0] as string);
    expect(answer.ok).toBe(false);
    expect(answer.error).toMatch(
      /^buffcore\.config\.ts: server\.systemPackages\[0\].*Nothing was built/,
    );
    expect(f.here.build).not.toHaveBeenCalled();
  });

  it('records the installed versions in ape build server --json, read without a shell or network', async () => {
    const f = fake();
    const stdout = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await server.buildServerAction({ json: true }, { ...f.deps, log: undefined });
    expect(process.exitCode).toBe(0);
    expect(JSON.parse(stdout.mock.calls[0]?.[0] as string).systemPackages).toEqual(VERSIONS);
    expect(f.readPackages).toHaveBeenCalledExactlyOnceWith([
      'run',
      '--rm',
      '--pull=never',
      '--network',
      'none',
      '--platform',
      'linux/amd64',
      '--entrypoint',
      'dpkg-query',
      `shop:${SHA}`,
      '-W',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: dpkg-query's own placeholders.
      '-f=${Package}\t${Version}\n',
      'openssh-client',
      'poppler-utils',
    ]);
  });

  it('fails the build with a plain sentence when a package cannot be installed, recording nothing', async () => {
    const f = fake(true);
    await expect(server.buildServer({}, f.deps)).rejects.toThrow(
      /see above\. The image did not build\. It installs system packages \(openssh-client, poppler-utils\)/,
    );
    expect(f.readPackages).not.toHaveBeenCalled();
  });

  it('fails when a listed package has no version in the image', async () => {
    const f = fake();
    f.readPackages.mockReturnValue('openssh-client\t1:9.2p1-2+deb12u3\n');
    await expect(server.buildServer({}, f.deps)).rejects.toThrow(
      /^poppler-utils is not installed in shop:a+ by that name/,
    );
    f.readPackages.mockImplementation(() => {
      throw new Error('Cannot connect to the Docker daemon');
    });
    await expect(server.buildServer({}, f.deps)).rejects.toThrow(
      /Docker said Cannot connect to the Docker daemon\./,
    );
  });

  const read = () => async (_command: string, script: string) =>
    script.includes('docker image inspect')
      ? ID
      : 'api=https://192.0.2.10\napp=https://192.0.2.10:8443\narch=arm64\ninternal=yes\nweb=yes\n';
  const shipTo = (f: ReturnType<typeof fake>) =>
    deploy(
      'ape@192.0.2.10',
      { json: true },
      { ...f.deps, checks: async () => {}, read, remote: () => async () => {} },
    );

  it("carries the versions in the deploy's record, read for the server's platform", async () => {
    const f = fake();
    const result = await shipTo(f);
    expect(result).toMatchObject({ result: 'deployed', systemPackages: VERSIONS });
    expect(f.readPackages.mock.calls[0]?.[0]).toContain('linux/arm64');
  });

  it('refuses a bad name in the deploy before building, recording no versions', async () => {
    config(['x;rm']);
    const f = fake();
    const result = await shipTo(f);
    expect(result).toMatchObject({ result: 'refused', systemPackages: null });
    expect(result.error).toMatch(/server\.systemPackages\[0\] \("x;rm"\)/);
    expect(f.here.build).not.toHaveBeenCalled();
  });

  it('records an unchanged deploy only from a local image with the running ID, else null', async () => {
    const source = dockerfile(plan(['openssh-client', 'poppler-utils'])).source;
    const scripts: string[] = [];
    const running = (id: string) => () => async (_command: string, script: string) => {
      scripts.push(script);
      return script === imageIdScript('shop')
        ? `${id}\n`
        : `api=https://192.0.2.10\napp=https://192.0.2.10:8443\narch=amd64\ninternal=yes\nweb=yes\nrunning=${source}\n`;
    };
    const unchanged = (f: ReturnType<typeof fake>, id: string) =>
      deploy(
        'ape@192.0.2.10',
        { json: true },
        { ...f.deps, read: running(id), remote: () => async () => {} },
      );
    const f = fake();
    expect(await unchanged(f, ID)).toMatchObject({ result: 'unchanged', systemPackages: VERSIONS });
    expect(scripts).toContain(imageIdScript('shop'));
    expect(f.readImage.mock.calls[0]?.[0]).toEqual(['image', 'inspect', `shop:${source}`]);
    expect(f.readPackages.mock.calls[0]?.[0]).toContain(`shop:${source}`);
    expect(f.here.build).not.toHaveBeenCalled();
    // Another build of the same source (or another computer's) is not what the server runs.
    const other = fake();
    const differs = await unchanged(other, `sha256:${'e'.repeat(64)}`);
    expect(differs).toMatchObject({ result: 'unchanged', systemPackages: null });
    expect(other.readPackages).not.toHaveBeenCalled();
    const gone = fake();
    gone.readImage.mockImplementation(() => {
      throw new Error('No such image');
    });
    expect((await unchanged(gone, ID)).systemPackages).toBeNull();
  });

  it('runs the RUN line’s exact-name loop: a different package installed fails it', () => {
    const text = systemPackageLines(['x.y']);
    const loop = text.slice(text.indexOf('for p in'), text.indexOf('done') + 'done'.length);
    // dpkg-query stands in as a function (a POSIX name, so the loop's one call is renamed): it says
    // installed only for the name it is given here. The rest of the loop runs as written.
    const stand = loop.replace('dpkg-query ', 'dpkg_query ');
    expect(stand.match(/dpkg_query/g)).toHaveLength(1);
    const as = (installed: string) =>
      spawnSync(
        'sh',
        ['-c', `dpkg_query() { [ "$3" = ${installed} ] && printf installed; }\n${stand}`],
        {
          encoding: 'utf8',
        },
      );
    const wrong = as('xxy');
    expect(wrong.status).not.toBe(0);
    expect(wrong.stderr).toContain(
      'ape: the system package x.y is not installed by that exact name',
    );
    expect(as('x.y').status).toBe(0);
  });

  it("reads an image's list from its label, checked again", async () => {
    const read = (label: string) => (args: string[]) =>
      args[0] === 'image' ? label : 'openssh-client\t1:9.2p1-2+deb12u3\n';
    expect(await imagePackages('shop:x', read('openssh-client\n'))).toEqual({
      'openssh-client': '1:9.2p1-2+deb12u3',
    });
    expect(await imagePackages('shop:x', read('<no value>'))).toEqual({});
    await expect(imagePackages('shop:x', read('x;rm'))).rejects.toThrow(
      /^The image shop:x's ape\.system-packages label names x;rm, which is not a Debian package name/,
    );
  });

  it('records {} for none, without asking Docker', async () => {
    config();
    const f = fake();
    expect((await shipTo(f)).systemPackages).toEqual({});
    expect((await server.buildServer({}, f.deps)).systemPackages).toEqual({});
    expect(f.readPackages).not.toHaveBeenCalled();
  });
});
