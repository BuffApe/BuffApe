// The real tool, once, through production's build: `local.build` pipes a git archive of a tiny
// repository into `docker build -f ape.Dockerfile -`, with the image's real last stage from
// `dockerfile()` (npm removed, the Docker CLI copied, WORKDIR, ENV, USER node, the labels) and
// openssh-client. Only the api and console stages are stand-ins: they would install the
// product's packages, which a two-file repository has none of. apt-get and the pinned Docker CLI
// image come from the network, so it is opt-in (APE_DOCKER_APT=1) and needs the base image already
// pulled; otherwise it is skipped, and the tests stay hermetic.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { local } from './commands/server/build.ts';
import { dockerfile, NODE_IMAGE } from './commands/server/image.ts';
import { imagePackages } from './commands/server/system-packages.ts';

const docker = (args: string[]) =>
  spawnSync('docker', args, { encoding: 'utf8', timeout: 600_000 });
const ready =
  process.env.APE_DOCKER_APT === '1' && docker(['image', 'inspect', NODE_IMAGE]).status === 0;
const platform = `linux/${process.arch === 'arm64' ? 'arm64' : 'amd64'}`;
const tag = `ape-system-packages-test:${randomBytes(6).toString('hex')}`;

describe.runIf(ready)('system packages in a real image (APE_DOCKER_APT=1)', () => {
  let repo = '';
  afterAll(() => {
    docker(['image', 'rm', '--force', tag]);
    if (repo) rmSync(repo, { recursive: true, force: true });
  });

  it('builds the last stage with openssh-client, runs ssh as node, and reads its version', async () => {
    repo = mkdtempSync(join(tmpdir(), 'ape-system-packages-'));
    const git = (...args: string[]) =>
      spawnSync('git', ['-c', 'user.name=ape', '-c', 'user.email=ape@example.invalid', ...args], {
        cwd: repo,
        encoding: 'utf8',
      });
    writeFileSync(join(repo, 'README'), 'fixture\n');
    git('init', '-q');
    git('add', '.');
    git('commit', '-qm', 'fixture');
    const sha = git('rev-parse', 'HEAD').stdout.trim();
    const { text } = dockerfile({
      name: 'fixture',
      commit: sha,
      pnpm: '9.15.4',
      dirs: { product: '.', api: 'api', admin: 'admin' },
      packages: { product: 'fixture', api: 'fixture-api', admin: 'fixture-admin' },
      systemPackages: ['openssh-client'],
    });
    const last = text.slice(text.lastIndexOf(`\nFROM ${NODE_IMAGE}\n`));
    const stubs = `FROM ${NODE_IMAGE} AS api\nRUN mkdir -p /src/api/node_modules/.bin\nFROM ${NODE_IMAGE} AS console\nRUN mkdir -p /src/admin/dist\n`;
    await local.build(repo, sha, `${stubs}${last}`, tag, platform, true);
    const ssh = docker(['run', '--rm', '--network', 'none', tag, 'sh', '-c', 'id -un; ssh -V']);
    expect(ssh.status, ssh.stderr).toBe(0);
    expect(ssh.stdout.trim()).toBe('node');
    expect(ssh.stderr).toMatch(/^OpenSSH_/);
    const versions = await imagePackages(tag);
    expect(Object.keys(versions)).toEqual(['openssh-client']);
    expect(versions['openssh-client']).toMatch(/^1:\d/);
  }, 900_000);
});
