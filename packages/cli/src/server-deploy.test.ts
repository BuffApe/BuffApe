import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { intakeWarningText } from './commands/intake-text.ts';
import { apeJson, COMMAND_TOOLS } from './commands/mcp-commands.ts';
import { archiveArgs, DOCKERFILE, type Local } from './commands/server/build.ts';
import { consolePaths } from './commands/server/caddyfile.ts';
import { deploy, imagePlan, workspaceOf } from './commands/server/deploy.ts';
import { checkDeploy } from './commands/server/deploy-chain.ts';
import { progressOutput } from './commands/server/deploy-output.ts';
import { DEPLOY_EXIT, report } from './commands/server/deploy-result.ts';
import {
  deployScript,
  healthScript,
  imageIdScript,
  LOAD_COMMAND,
  parseState,
  SCRIPT_EXIT,
  type ServerState,
  stateScript,
} from './commands/server/deploy-script.ts';
import { verifyBeforeShip } from './commands/server/deploy-verify.ts';
import { intakeWarnings } from './commands/server/deploy-warnings.ts';
import { composeFile, hardeningMark, otherProducts } from './commands/server/files.ts';
import { dockerfile } from './commands/server/image.ts';
import { consoleParts } from './commands/server/pages.ts';
import { SCRIPT_COMMAND, setupScript } from './commands/server/script.ts';
import { StepFailed, here as shellHere } from './commands/server/ssh.ts';
import { findRoot } from './project.ts';

const dirs: string[] = [];
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'ape-deploy-'));
  dirs.push(dir);
  return dir;
};
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const SHA = 'a'.repeat(40);
const DIGEST = `@sha256:${'d'.repeat(64)}`;

/** A product, `shop`, with a worker, a container built from services/counter and a pinned one. */
function containerProduct(): string {
  const product = tempDir();
  const file = (path: string, text: string) => {
    mkdirSync(join(product, path, '..'), { recursive: true });
    writeFileSync(join(product, path), text);
  };
  file('package.json', JSON.stringify({ name: 'shop', packageManager: 'pnpm@9.15.4' }));
  file('pnpm-lock.yaml', '');
  file('apps/admin/package.json', JSON.stringify({ name: 'shop-admin' }));
  file(
    'apps/api/package.json',
    JSON.stringify({ name: 'shop-api', dependencies: { '@buffcore/cli': '0.6.0' } }),
  );
  file('services/counter/Dockerfile', 'FROM scratch\n');
  const counter = `{ name: 'counter', build: 'services/counter', port: 4410, health: ['true'], volume: '/data', size: { cpus: 0.25, memoryMb: 128 } }`;
  const cache = `{ name: 'cache', image: 'cache:1${DIGEST}', health: ['true'], size: { cpus: 0.25, memoryMb: 64 } }`;
  file(
    'buffcore.config.ts',
    `export default { name: 'shop', buffcore: '0.6.0', platforms: ['web'], locales: ['en'], features: [], processes: [{ name: 'worker', entry: 'src/worker.ts' }, ${counter}, ${cache}] };`,
  );
  return product;
}
const IMAGE_ID = `sha256:${'c'.repeat(64)}`;
const root = findRoot();
const workspace = workspaceOf(root);
const urls = { api: 'https://192.0.2.10', app: 'https://192.0.2.10' };
const state: ServerState = {
  ...urls,
  arch: 'amd64',
  internal: true,
  running: '',
  deployKey: '',
  web: true,
};
const playground = () => imagePlan(root, workspace, { name: 'playground', commit: SHA });
/** The playground's site answers its root: its server's Caddyfile names the console's paths. */
const playgroundConsole = consolePaths(await consoleParts(root));

describe('deploy warning transport', () => {
  it('documents both warning forms and keeps one consistent FU8 release entry', () => {
    const documentation = readFileSync(join(workspace, 'docs/AI_NATIVE.md'), 'utf8');
    const deployLine =
      documentation.split('\n').find((line) => line.startsWith('- **`ape deploy --json`**')) ?? '';
    expect(deployLine).toContain('error, warnings, ms');
    expect(deployLine).toContain('{ extension, count }');
    expect(deployLine).toContain("{ kind: 'intake-unchecked' }");
    // FU8's entry lives under Unreleased until a release cut moves it into that release's section.
    const entries = readFileSync(join(workspace, 'CHANGELOG.md'), 'utf8')
      .split('\n')
      .filter((line) => line.startsWith('- ') && line.includes('FU8'));
    expect(entries).toHaveLength(1);
    expect(entries[0]).toContain('not yet revoked (expired keys count too)');
    expect(entries[0]).not.toContain('live-key counts');
  });

  it('keeps only validated extension names and counts from mixed deploy output', () => {
    const output = [
      'Health: {"status":"ok"}',
      'private progress text',
      '{broken',
      JSON.stringify({ intakeOrphans: [{ extension: 'alpha;bad', count: 3 }] }),
      JSON.stringify({ intakeOrphans: [{ extension: 'alpha', count: -1 }] }),
      JSON.stringify({ intakeOrphans: [{ extension: 'alpha', count: 1.5 }] }),
      JSON.stringify({ intakeOrphans: [{ extension: 'alpha', count: 3, secret: 'private-key' }] }),
    ].join('\n');
    expect(intakeWarnings(output)).toEqual([{ extension: 'alpha', count: 3 }]);
    expect(intakeWarnings('no JSON result')).toEqual([{ kind: 'intake-unchecked' }]);
    expect(intakeWarnings()).toEqual([{ kind: 'intake-unchecked' }]);
    expect(intakeWarnings('{"intakeOrphans":[]}')).toEqual([]);
    expect(intakeWarnings('{"intakeOrphans":null}')).toEqual([{ kind: 'intake-unchecked' }]);
    expect(intakeWarnings('{"intakeOrphans":[]}\n{"intakeOrphans":null}')).toEqual([
      { kind: 'intake-unchecked' },
    ]);
    expect(intakeWarnings('{"intakeOrphans":[]}\n{"intakeOrphans":"bad"}')).toEqual([
      { kind: 'intake-unchecked' },
    ]);
  });

  it('captures machine lines without showing them, keeping ordinary progress in the chosen stream', async () => {
    const visible = 'ordinary progress\r\nHealth: {"status":"ok"}\nfinished';
    const message = 'ordinary progress\r\n{"intakeOrphans":[]}\nHealth: {"status":"ok"}\nfinished';
    for (const mode of ['show', 'stderr', 'keep'] as const) {
      const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
      const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
      try {
        expect(await shellHere(mode).run('cat', message)).toBe(message);
        const text = (spy: typeof stdout) =>
          spy.mock.calls.map(([chunk]) => String(chunk)).join('');
        expect(text(stdout)).toBe(mode === 'show' ? visible : '');
        expect(text(stderr)).toBe(mode === 'stderr' ? visible : '');
      } finally {
        stdout.mockRestore();
        stderr.mockRestore();
      }
    }
  });

  it('hides records split across chunks, including an unterminated unchecked record', () => {
    const shown: string[] = [];
    const progress = progressOutput((text) => shown.push(text));
    for (const chunk of ['ready\n{"intake', 'Orphans":[]}\nré', 'sumé\n{"intakeOrphans":', 'null}'])
      progress.data(chunk);
    progress.end();
    expect(shown.join('')).toBe('ready\nrésumé\n');
  });

  it('shows words for unchecked results, never claiming there are no orphan keys', async () => {
    const unchecked = [{ kind: 'intake-unchecked' as const }];
    for (const output of [
      '',
      'unknown command intake',
      '{"intakeOrphans":null}',
      '{"intakeOrphans":[]}',
    ]) {
      const { deps, log } = stubbed({ running: '' });
      const result = await deploy(
        'ape@192.0.2.10',
        { identity: 'made-up-key' },
        {
          ...deps,
          remote: () => async () => output,
        },
      );
      const warnings = output === '{"intakeOrphans":[]}' ? [] : unchecked;
      expect(result).toMatchObject({ ok: true, result: 'deployed', warnings });
      expect(log.filter((line) => line.startsWith('Warning:'))).toEqual(
        warnings.map(intakeWarningText),
      );
      expect(log.join('\n')).not.toContain('"intakeOrphans"');
    }
  });

  it('includes warnings in the JSON result and the MCP answer, without other output or secrets', async () => {
    const { deps } = stubbed({ running: '' });
    const warnings = [{ extension: 'alpha', count: 3 }];
    const output = `progress\n${JSON.stringify({ intakeOrphans: [{ ...warnings[0], secret: 'private-key' }] })}\n`;
    const result = await deploy(
      'ape@192.0.2.10',
      { identity: 'made-up-key', json: true },
      {
        ...deps,
        remote: () => async (_command, input) =>
          typeof input === 'string' && input.includes('intake orphans') ? output : '',
      },
    );
    expect(result).toMatchObject({ ok: true, result: 'deployed', warnings });
    const stdout = vi.spyOn(console, 'log').mockImplementation(() => {});
    const previous = process.exitCode;
    try {
      report(result, true);
      const json = String(stdout.mock.calls[0]?.[0]);
      expect(JSON.parse(json).warnings).toEqual(warnings);
      const args = COMMAND_TOOLS.server_deploy?.args({ destination: 'ape@192.0.2.10' }) ?? [];
      const mcp = await apeJson(args, root, async () => ({
        code: 0,
        stdout: json,
        stderr: 'private-progress',
      }));
      expect(JSON.parse(mcp).warnings).toEqual(warnings);
      expect(mcp).not.toMatch(/private-key|private-progress/);
    } finally {
      stdout.mockRestore();
      process.exitCode = previous;
    }
  });

  it('carries the unchecked warning through the JSON and MCP answer too', async () => {
    const { deps } = stubbed({ running: '' });
    const result = await deploy(
      'ape@192.0.2.10',
      { identity: 'made-up-key', json: true },
      {
        ...deps,
        remote: () => async () => '{"intakeOrphans":null}',
      },
    );
    const json = JSON.stringify(result);
    const mcp = await apeJson(['deploy', 'ape@192.0.2.10'], root, async () => ({
      code: 0,
      stdout: json,
      stderr: '',
    }));
    expect(JSON.parse(mcp)).toMatchObject({
      ok: true,
      result: 'deployed',
      warnings: [{ kind: 'intake-unchecked' }],
    });
    expect(intakeWarningText({ kind: 'intake-unchecked' })).toMatch(
      /could not be checked.*ape intake orphans.*server/,
    );
  });
});

/** What the server answers about itself: setup made it; `running` is the API's image source. */
const answer = (running = '') =>
  `api=https://192.0.2.10\napp=https://192.0.2.10\narch=amd64\ninternal=yes\nweb=yes\n${running ? `running=${running}\n` : ''}`;

/** A deploy with SSH, git and Docker stubbed: what it decides and sends. */
function stubbed(
  server: { running: string; services?: string; commit?: string },
  commit = { sha: SHA, changed: false },
  product = root,
) {
  const sent: { command: string; input: string | Readable }[] = [];
  const built: { sha: string; text: string; tag: string; platform: string }[] = [];
  const folders: { folder: string; tag: string; labels: Record<string, string> }[] = [];
  const saved: string[][] = [];
  const log: string[] = [];
  const image = Readable.from(['the image']);
  const here: Local = {
    commit: () => commit,
    build: async (_workspace, sha, text, tag, platform) => {
      built.push({ sha, text, tag, platform });
    },
    buildFolder: async (_workspace, _sha, folder, tag, { labels }) => {
      folders.push({ folder: folder.replaceAll('\\', '/'), tag, labels });
    },
    save: (tags) => {
      saved.push(tags);
      return image;
    },
  };
  const said = (running: string) =>
    `${answer(running)}${product === root ? `console=${playgroundConsole}\n` : ''}${server.services ? `services=${server.services}\nhardening=${hardeningMark(undefined)}\n` : ''}${server.commit ? `commit=${server.commit}\n` : ''}`;
  const deps = {
    root: product,
    local: here,
    checks: async () => {},
    log: (line: string) => log.push(line),
    read: (destination: string, identity?: string) => {
      expect([destination, identity]).toEqual(['ape@192.0.2.10', 'made-up-key']);
      return async (command: string, input: string) => {
        sent.push({ command, input });
        // The image's ID, as the server's Docker names it once the image is loaded.
        return input.includes('docker image inspect') ? `${IMAGE_ID}\n` : said(server.running);
      };
    },
    remote: () => async (command: string, input: string | Readable) => {
      sent.push({ command, input });
      return '{"intakeOrphans":[]}';
    },
  };
  return { sent, built, folders, saved, log, image, deps };
}

describe('the image', () => {
  it("installs only the API's dependencies and keeps the console's files, from the commit", () => {
    const { text } = dockerfile(playground());
    expect(text).toContain(
      'pnpm install --frozen-lockfile --store-dir /pnpm/store --prod --filter-prod "playground..." --filter-prod "playground"',
    );
    expect(text).toContain(
      "find node_modules/.pnpm -maxdepth 1 -name '*-musl@*' -exec rm -rf {} +",
    );
    // The console reads the product's buffcore.config.ts, so the product's own dependencies too,
    // and may import the API's route contracts, so the API's.
    expect(text).toContain(
      '--filter "playground-admin..." --filter "playground" --filter "playground..." ',
    );
    expect(text).toContain('pnpm --dir apps/playground/admin run build');
    // No server's address: the console reads its own when it starts, so one image runs anywhere.
    expect(text).not.toMatch(/VITE_API_URL|VITE_APP_URL|192\.0\.2\.10/);
    expect(text).toContain('COPY --from=console /src/apps/playground/admin/dist /console');
    // The web app, exported as ape build web does, with a stand-in API address deploy replaces.
    expect(text).toContain(
      '--filter "playground-app..." --filter "playground" --filter "playground..." ',
    );
    expect(text).toContain(
      'NODE_ENV=production EXPO_NO_TELEMETRY=1 EXPO_PUBLIC_API_URL=https://ape-api.invalid pnpm --dir apps/playground/app exec expo export --platform web --output-dir /web',
    );
    expect(text).toContain('COPY --from=web /web /web');
    expect(text).toContain('WORKDIR /app/apps/playground');
    expect(text).toContain(`APE_RELEASE=${SHA.slice(0, 12)}`);
    expect(text).toContain('PATH=/app/apps/playground/node_modules/.bin:$PATH');
    // BuffCore's packages are TypeScript here, .tsx too: every process runs through tsx, as in development.
    expect(text).toContain(' NODE_OPTIONS=--import=tsx\n');
    expect(text).toContain('USER node');
    // Node's image brings npm, corepack and yarn; a release keeps none (deploy refuses them).
    expect(text).toContain('rm -f npm npx corepack yarn yarnpkg');
    expect(text).toMatch(/LABEL ape\.product="playground" ape\.source="[0-9a-f]{16}"\n$/);
    expect(text).not.toContain('ape.commit');
    // Exact versions, never a moving tag; nothing reads a settings file.
    for (const from of text.matchAll(/(?:FROM|--from=)(\S+:\S+)/g))
      expect(from[1]).toMatch(/:\d+\.\d+\.\d+/);
    expect(text).not.toContain('.env');
  });

  it("starts ape in an image installed with --prod: the image's NODE_OPTIONS loads tsx, never the CLI", () => {
    const cli = join(workspace, 'packages', 'cli');
    const bin = readFileSync(join(cli, 'bin', 'ape.mjs'), 'utf8');
    const loads = [...bin.matchAll(/import\('([^.'][^'/]*)/g)].map((m) => m[1]);
    expect(loads).toEqual(['tsx']);
    // tsx is only a dev dependency, so --prod leaves it out: the bin imports it only when
    // NODE_OPTIONS hasn't loaded it, and the image sets NODE_OPTIONS (the test above).
    const { dependencies } = JSON.parse(readFileSync(join(cli, 'package.json'), 'utf8'));
    expect(Object.keys(dependencies)).not.toContain('tsx');
    expect(bin).toContain("if (!process.env.NODE_OPTIONS?.includes('--import=tsx'))");
  });

  it('has a source that changes with the commit, and only then: the same in staging and production', () => {
    const { source } = dockerfile(playground());
    expect(dockerfile(playground()).source).toBe(source);
    expect(dockerfile({ ...playground(), commit: 'b'.repeat(40) }).source).not.toBe(source);
  });

  it("runs a product from its root, with ape from apps/api's dependencies, and no tsx", () => {
    const product = tempDir();
    const pkg = (dir: string, json: object) => {
      mkdirSync(join(product, dir), { recursive: true });
      writeFileSync(join(product, dir, 'package.json'), JSON.stringify(json));
    };
    pkg('.', { name: 'shop', packageManager: 'pnpm@9.15.4' });
    pkg('apps/admin', { name: 'shop-admin' });
    pkg('apps/api', { name: 'shop-api', dependencies: { zod: '4.6.5' } });
    const site = { name: 'shop', commit: SHA };
    expect(() => imagePlan(product, product, site)).toThrow(
      'apps/api/package.json must list @buffcore/cli in its dependencies',
    );
    pkg('apps/api', {
      name: 'shop-api',
      dependencies: { zod: '4.6.5', '@buffcore/cli': '0.6.0' },
    });
    const plan = imagePlan(product, product, site);
    expect(plan).toMatchObject({
      pnpm: '9.15.4',
      dirs: { product: '.', api: 'apps/api', admin: 'apps/admin' },
      packages: { product: 'shop', api: 'shop-api', admin: 'shop-admin' },
    });
    const { text } = dockerfile(plan);
    expect(text).toContain('WORKDIR /app\n');
    expect(text).toContain('PATH=/app/apps/api/node_modules/.bin:$PATH');
    expect(text).not.toContain('tsx');
    // No web app: no stage for one.
    expect(plan.dirs.app).toBeUndefined();
    expect(text).not.toContain('/web');
    pkg('apps/app', { name: 'shop-app' });
    const withApp = imagePlan(product, product, site);
    expect(withApp).toMatchObject({ dirs: { app: 'apps/app' }, packages: { app: 'shop-app' } });
    expect(dockerfile(withApp).text).toContain('pnpm --dir apps/app exec expo export');
    pkg('apps/app', {});
    expect(() => imagePlan(product, product, site)).toThrow(/web app's package.json need names/);
    rmSync(join(product, 'apps', 'admin'), { recursive: true });
    expect(() => imagePlan(product, product, site)).toThrow(/No admin console/);
  });

  it('is built from committed files only, never prototype screenshots or a .env', () => {
    const repo = tempDir();
    const git = (...args: string[]) =>
      spawnSync('git', args, { cwd: repo, encoding: 'buffer' }).stdout as Buffer;
    git('init', '-q');
    mkdirSync(join(repo, 'apps', 'prototype', 'snapshots', 'v1'), { recursive: true });
    writeFileSync(join(repo, 'apps', 'prototype', 'snapshots', 'v1', 'scene.png'), 'png');
    writeFileSync(join(repo, 'apps', 'prototype', 'scenes.ts'), 'export {};');
    writeFileSync(join(repo, 'package.json'), '{}');
    git('add', '.');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-qm', 'one');
    writeFileSync(join(repo, '.env'), 'APE_AUTH_SECRET=made-up');
    writeFileSync(join(repo, 'package.json'), '{"changed":true}');
    const file = join(tempDir(), DOCKERFILE);
    writeFileSync(file, 'FROM scratch\n');
    const tar = git(...archiveArgs('HEAD', file));
    const names: string[] = [];
    for (let at = 0; at + 512 <= tar.length; ) {
      const name = tar
        .subarray(at, at + 100)
        .toString('utf8')
        .replace(/\0.*$/s, '');
      const size = Number.parseInt(tar.subarray(at + 124, at + 136).toString('utf8'), 8) || 0;
      if (name && tar[at + 156] !== 'g'.charCodeAt(0)) names.push(name);
      at += 512 + Math.ceil(size / 512) * 512;
    }
    expect(names.sort()).toEqual([
      DOCKERFILE,
      'apps/',
      'apps/prototype/',
      'apps/prototype/scenes.ts',
      'package.json',
    ]);
    expect(tar.toString('utf8')).not.toContain('changed');
  });
});

describe('the server', () => {
  it('is one product’s: another product’s stack is refused before anything changes', () => {
    const srv = mkdtempSync(join(tmpdir(), 'ape-srv-'));
    for (const name of ['playground', 'blog', 'empty']) mkdirSync(join(srv, name));
    for (const name of ['playground', 'blog']) writeFileSync(join(srv, name, 'compose.yml'), '');
    const others = (name: string) =>
      spawnSync('sh', ['-s'], {
        input: `set -eu\n${otherProducts(name).replaceAll('/srv/', `${srv.replaceAll('\\', '/')}/`)}`,
        encoding: 'utf8',
      }).stdout;
    expect(others('playground')).toBe('other=blog\n');
    rmSync(join(srv, 'blog'), { recursive: true });
    expect(others('playground')).toBe('');
    rmSync(srv, { recursive: true });
    expect(stateScript('playground')).toContain(otherProducts('playground'));
    expect(() => parseState(`other=blog\n${answer()}`, 'm@h', 'playground')).toThrow(
      /^m@h already runs blog \(\/srv\/blog\): a server runs one product.*Nothing was changed\.$/,
    );
  });

  it('reads only the addresses and the deploy key from the settings, and is refused before setup', () => {
    const script = stateScript('playground');
    const env = script.split('\n').filter((line) => line.includes('.env'));
    expect(env).toEqual([
      'if [ ! -f "$dir/.env" ]; then exit 0; fi',
      `sed -n -e "s/^APE_API_URL='\\(.*\\)'$/api=\\1/p" -e "s/^APE_APP_URL='\\(.*\\)'$/app=\\1/p" -e "s/^APE_DEPLOY_PUBLIC_KEY='\\(.*\\)'$/deploy_key=\\1/p" "$dir/.env"`,
    ]);
    expect(parseState(answer('abc'), 'ape@192.0.2.10', 'playground')).toEqual({
      ...state,
      running: 'abc',
    });
    expect(parseState(`${answer()}deploy_key=made-up`, 'm@h', 'p').deployKey).toBe('made-up');
    expect(parseState(answer().replace('web=yes\n', ''), 'm@h', 'p').web).toBeUndefined();
    expect(script).toContain(`if grep -q '/srv/app' "$dir/Caddyfile"; then echo web=yes; fi`);
    expect(() => parseState('', 'ape@192.0.2.10', 'playground')).toThrow(
      'ape@192.0.2.10 has no /srv/playground/.env: run ape server setup there first.',
    );
    expect(() => parseState('api=http://192.0.2.10', 'm@h', 'p')).toThrow(/is not HTTPS/);
    expect(() => parseState('api=https://a.test; rm -rf /', 'm@h', 'p')).toThrow(/not an address/);
  });

  it('reads the deployed commit from the running image instead of treating its source hash as git', () => {
    expect(stateScript('playground')).toContain(
      `docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$api" | sed -n 's/^APE_RELEASE=/commit=/p'`,
    );
    expect(
      parseState(`${answer('image-source')}commit=${SHA.slice(0, 12)}\n`, 'm@h', 'p'),
    ).toMatchObject({
      running: 'image-source',
      commit: SHA.slice(0, 12),
    });
    expect(parseState(answer('image-source'), 'm@h', 'p').commit).toBeUndefined();
    expect(
      parseState(`${answer('image-source')}commit=<no value>\n`, 'm@h', 'p').commit,
    ).toBeUndefined();
  });

  it('locks, backs up with the image that runs, migrates with the new one, restarts, checks health, and can go back', () => {
    const script = deployScript('playground', state, { ref: 'playground:abc', untag: true });
    const order = [
      'flock -n 9',
      'docker tag "$previous" playground:previous',
      'docker compose run --rm -T ape migrate reads',
      'docker compose run --rm -T ape backup',
      'docker tag "$new" playground',
      'docker compose run --rm -T ape migrate check --reads - <"$reads" 2>&1',
      'docker compose run --rm -T ape migrate </dev/null',
      'files_from "$new"',
      'before=$(looks)',
      'docker compose up -d --wait --wait-timeout 300 --remove-orphans && healthy && steady "$before"',
      `timeout --kill-after=5s 120s docker compose run --rm -T ape intake orphans --json </dev/null || printf '%s\\n' '{"intakeOrphans":null}'`,
      'docker image prune -f --filter label=ape.product=playground',
      'files_from playground',
    ].map((step) => script.indexOf(step));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(script).toContain('if ! diff -r "$files/$f" "$f"');
    // The web app's stand-in API address becomes this server's.
    expect(script).toContain("sed -i 's|https://ape-api.invalid|https://192.0.2.10|g'");
    expect(script).toContain(`new='playground:abc'`);
    expect(script).toContain('docker image rm "$new"');
    expect(script).not.toContain('the approval names');
    expect(script).not.toMatch(/set -[a-z]*x/);
    // An image given to --local is checked against its approval first, and left as it is.
    const local = deployScript('playground', state, { ref: "it's", approved: 'sha256:abc' });
    expect(local.indexOf('the approval names')).toBeLessThan(local.indexOf('flock'));
    expect(local).toContain(`new='it'\\''s'`);
    expect(local).not.toContain('docker image rm "$new"');
    // A failed first deploy takes back only the product's own tag, never the image's name.
    expect(local).toContain(
      'else [ "$new" = playground ] || docker image rm playground >/dev/null 2>&1 || true; fi',
    );
  });

  it("never lets a command read the rest of the script, which is the shell's input", () => {
    const plan = {
      name: 'shop',
      address: '192.0.2.10',
      tls: 'internal' as const,
      images: { postgres: 'pg:18', redis: 'redis:8' },
      services: [{ name: 'api', entry: 'apps/api/src/server.ts' }],
    };
    const scripts = [
      setupScript(plan),
      deployScript('shop', state, { ref: 'shop:abc', untag: true }),
      healthScript('shop', state),
    ];
    // Commands the shell runs (not the files it writes, such as the cron's lines).
    const reading =
      scripts
        .join('\n')
        .match(
          /^\s*(?:if !? ?(?:(?:check|blocks)_output=\$\()?)?(?:timeout \S+ \S+ )?docker compose (?:exec|run)[^\n)]*/gm,
        ) ?? [];
    expect(reading).toHaveLength(9);
    // Each reads nothing, or the running release's reads (the migration check).
    for (const command of reading) expect(command).toMatch(/<\/dev\/null|<"\$reads"/);
  });

  it("checks health through Caddy and HTTPS, trusting Caddy's own root only for its own certificate", () => {
    // An address: reached as itself (Caddy picks the certificate by it), with Caddy's root only.
    const internal = healthScript('playground', state);
    expect(internal).toContain(
      'docker compose exec -T caddy cat /data/caddy/pki/authorities/local/root.crt </dev/null >"$ca"',
    );
    expect(internal).toContain('--retry-all-errors --cacert "$ca" https://192.0.2.10/health');
    expect(internal).not.toContain('--connect-to');
    // A domain: reached on this server whatever its DNS says, with the system's roots.
    const domain = healthScript('shop', {
      ...state,
      api: 'https://shop.example.test',
      internal: false,
    });
    expect(domain).toContain('--connect-to ::127.0.0.1:443 https://shop.example.test/health');
    expect(domain).not.toContain('--cacert');
  });

  it('runs one-off commands as root, the rest as the image says (node)', () => {
    const plan = {
      name: 'shop',
      address: 'shop.example.test',
      tls: 'letsencrypt' as const,
      images: { postgres: 'pg:18', redis: 'redis:8' },
      services: [{ name: 'api', entry: 'apps/api/src/server.ts' }],
    };
    const compose = composeFile(plan);
    expect(compose.match(/^\s+user:/gm)).toHaveLength(1);
    expect(compose.slice(compose.indexOf('  ape:'))).toContain('user: root');
  });
});

describe('ape deploy', () => {
  const checkedDeploy = (message?: string, lintCode: number | null = 0) => {
    const product = containerProduct();
    const git = (...args: string[]) => {
      const result = spawnSync('git', args, { cwd: product, encoding: 'utf8' });
      expect(result.status, result.stderr).toBe(0);
      return result.stdout.trim();
    };
    git('init', '-q', '-b', 'main');
    git('config', 'user.name', 'Dev');
    git('config', 'user.email', 'dev@example.test');
    git('commit', '-q', '--allow-empty', '-m', 'already deployed without trailers');
    const base = git('rev-parse', 'HEAD');
    git('commit', '-q', '--allow-empty', '-m', 'docs: plan the next change');
    let changeCommit: string | undefined;
    if (message) {
      git('switch', '-q', '-c', 'change/C-012-inbox');
      git('commit', '-q', '--allow-empty', '-m', message);
      changeCommit = git('rev-parse', 'HEAD');
      git('switch', '-q', 'main');
      git('merge', '-q', '--no-ff', 'change/C-012-inbox');
      git('branch', '-d', 'change/C-012-inbox');
    }
    const sha = git('rev-parse', 'HEAD');
    const fake = stubbed(
      { running: 'old-image-source', commit: base.slice(0, 12) },
      { sha, changed: false },
      product,
    );
    const lint = vi.fn(() => lintCode);
    const checks: typeof checkDeploy = (root, workspace, sha, state, json, _lint, log, verify) =>
      checkDeploy(root, workspace, sha, state, json, lint, log, verify);
    return { ...fake, base, sha, changeCommit, git, lint, deps: { ...fake.deps, checks } };
  };

  it('refuses skipped trailers before lint, building or sending anything', async () => {
    const { deps, built, saved, sent, lint, changeCommit } = checkedDeploy('skipped hooks');
    const result = await deploy('ape@192.0.2.10', { identity: 'made-up-key', json: true }, deps);
    expect(result).toMatchObject({ ok: false, result: 'refused', image: null });
    expect(result.error).toContain('commit trailer check failed');
    expect(result.error).toContain(changeCommit as string);
    expect(DEPLOY_EXIT[result.result]).toBe(2);
    expect(lint).not.toHaveBeenCalled();
    expect(built).toEqual([]);
    expect(saved).toEqual([]);
    expect(sent).toHaveLength(1);
  });

  it.each([1, null])(
    'refuses a failing or unavailable lint (%s) before building or sending',
    async (code) => {
      const { deps, built, saved, sent, lint } = checkedDeploy(
        'feat: inbox\n\nChange: C-012\nTask: build inbox',
        code,
      );
      const result = await deploy('ape@192.0.2.10', { identity: 'made-up-key', json: true }, deps);
      expect(result).toMatchObject({
        ok: false,
        result: 'refused',
        image: null,
        error: expect.stringContaining('pnpm lint failed'),
      });
      expect(DEPLOY_EXIT[result.result]).toBe(2);
      expect(lint).toHaveBeenCalledWith(deps.root, true);
      expect(built).toEqual([]);
      expect(saved).toEqual([]);
      expect(sent).toHaveLength(1);
    },
  );

  it('deploys an older image with only APE_RELEASE, expanding it before checking trailers', async () => {
    const { deps, built, lint, sha, log } = checkedDeploy(
      'feat: inbox\n\nChange: C-012\nTask: build inbox',
    );
    const result = await deploy('ape@192.0.2.10', { identity: 'made-up-key' }, deps);
    expect(result).toMatchObject({ ok: true, result: 'deployed', commit: sha });
    expect(lint).toHaveBeenCalledWith(deps.root, false);
    expect(built).toHaveLength(1);
    expect(log.join('\n')).not.toContain('not in this clone');
  });

  it('deploys a plan commit on main with no trailers', async () => {
    const { deps, built, lint } = checkedDeploy();
    const result = await deploy('ape@192.0.2.10', { identity: 'made-up-key' }, deps);
    expect(result.result).toBe('deployed');
    expect(lint).toHaveBeenCalledOnce();
    expect(built).toHaveLength(1);
  });

  const withVerify = (code: number, output = '') => {
    const fake = checkedDeploy();
    const pkg = JSON.parse(readFileSync(join(fake.deps.root, 'package.json'), 'utf8'));
    writeFileSync(
      join(fake.deps.root, 'package.json'),
      JSON.stringify({ ...pkg, scripts: { verify: 'turbo run test --force' } }),
    );
    const verify = vi.fn(async () => ({ code, output }));
    return { ...fake, verify, deps: { ...fake.deps, verify } };
  };

  it('runs pnpm verify on the commit to ship and stops before building when it fails, naming the check', async () => {
    const turbo = ' Tasks:    3 successful, 4 total\nFailed:    @shop/api#test\n';
    const { deps, built, saved, verify, lint } = withVerify(1, turbo);
    const result = await deploy('ape@192.0.2.10', { identity: 'made-up-key', json: true }, deps);
    expect(result).toMatchObject({ ok: false, result: 'refused', image: null });
    expect(result.error).toBe(
      'Deploy refused: pnpm verify failed. Failing checks: @shop/api#test. Nothing was built or sent.',
    );
    expect(DEPLOY_EXIT[result.result]).toBe(2);
    // pnpm verify lints too, so lint doesn't run a second time.
    expect(lint).not.toHaveBeenCalled();
    expect(verify).toHaveBeenCalledWith(deps.root, true);
    expect(built).toEqual([]);
    expect(saved).toEqual([]);
  });

  it('says the exit code when verify fails without naming a task', async () => {
    const { deps, built } = withVerify(2, 'something broke');
    const result = await deploy('ape@192.0.2.10', { identity: 'made-up-key' }, deps);
    expect(result.error).toBe(
      'Deploy refused: pnpm verify failed (exit code 2); its output above names the check that failed, such as lint. Nothing was built or sent.',
    );
    expect(built).toEqual([]);
  });

  it('goes on to build and ship when verify passes', async () => {
    const { deps, built, verify, log } = withVerify(0);
    const result = await deploy('ape@192.0.2.10', { identity: 'made-up-key' }, deps);
    expect(result.result).toBe('deployed');
    expect(verify).toHaveBeenCalledWith(deps.root, false);
    expect(log).toContain('Running pnpm verify, the full check, on the commit to ship...');
    expect(built).toHaveLength(1);
  });

  it('says so and goes on when the product has no verify script', async () => {
    const { deps, built, log, lint } = checkedDeploy();
    const verify = vi.fn(async () => ({ code: 1, output: '' }));
    const result = await deploy(
      'ape@192.0.2.10',
      { identity: 'made-up-key' },
      {
        ...deps,
        verify,
      },
    );
    expect(result.result).toBe('deployed');
    expect(verify).not.toHaveBeenCalled();
    expect(lint).toHaveBeenCalledOnce();
    expect(log.join('\n')).toContain('no verify script');
    expect(built).toHaveLength(1);
  });

  it.each([
    [0, true],
    [1, false],
  ])('runs the product verify script for real (exit %s)', async (code, passes) => {
    const product = tempDir();
    writeFileSync(
      join(product, 'package.json'),
      JSON.stringify({ name: 'shop', scripts: { verify: `node -e "process.exit(${code})"` } }),
    );
    const run = verifyBeforeShip(product, true, () => {});
    if (passes) await expect(run).resolves.toBe(true);
    else await expect(run).rejects.toThrow(/pnpm verify failed \(exit code 1\)/);
  });

  it('first deploy accepts untrailed initial and plan commits and still runs lint', async () => {
    const { deps, built, lint } = checkedDeploy();
    const result = await deploy(
      'ape@192.0.2.10',
      { identity: 'made-up-key' },
      {
        ...deps,
        read: () => async () => answer(),
      },
    );
    expect(result.result).toBe('deployed');
    expect(lint).toHaveBeenCalledOnce();
    expect(built).toHaveLength(1);
  });

  it('first deploy skips history entirely but refuses failing lint', async () => {
    const lint = vi.fn(() => 0);
    await expect(
      checkDeploy('product', 'not-a-git-repository', 'not-a-revision', { running: '' }, true, lint),
    ).resolves.toBeUndefined();
    expect(lint).toHaveBeenCalledWith('product', true);
    const { deps, built } = checkedDeploy('untrailed merged change', 1);
    const result = await deploy(
      'ape@192.0.2.10',
      { identity: 'made-up-key' },
      {
        ...deps,
        read: () => async () => answer(),
      },
    );
    expect(result).toMatchObject({
      result: 'refused',
      error: expect.stringContaining('pnpm lint failed'),
    });
    expect(built).toEqual([]);
  });

  it.each(['', 'a'.repeat(11), 'g'.repeat(12), 'a'.repeat(13), 'a'.repeat(40), '--all'])(
    'refuses an invalid deployed commit even without a running image: %s',
    async (commit) => {
      const lint = vi.fn(() => 0);
      await expect(
        checkDeploy('product', 'workspace', SHA, { running: '', commit }, false, lint),
      ).rejects.toThrow(/no valid deployed commit/);
      expect(lint).not.toHaveBeenCalled();
    },
  );

  it('runs the product lint command, accepting success and refusing failure', async () => {
    const { deps, sha, base } = checkedDeploy('feat: inbox\n\nChange: C-012\nTask: build inbox');
    const file = join(deps.root, 'package.json');
    const pkg = JSON.parse(readFileSync(file, 'utf8'));
    const state = { running: 'old', commit: base.slice(0, 12) };
    for (const code of [0, 7]) {
      writeFileSync(
        file,
        JSON.stringify({ ...pkg, scripts: { lint: `node -e "process.exit(${code})"` } }),
      );
      const run = checkDeploy(deps.root, deps.root, sha, state, true);
      if (code === 0) await expect(run).resolves.toBeUndefined();
      else await expect(run).rejects.toThrow(/pnpm lint failed/);
    }
  });

  it('falls back to a first-deploy trailer check with one line for an unknown short SHA', async () => {
    const { deps, built, lint, log } = checkedDeploy('untrailed merged change');
    const result = await deploy(
      'ape@192.0.2.10',
      { identity: 'made-up-key', json: true },
      {
        ...deps,
        read: () => async (_command, script) =>
          script.includes('docker image inspect')
            ? IMAGE_ID
            : `${answer('old-source')}commit=deadbeefcafe\n`,
      },
    );
    expect(result.result).toBe('deployed');
    expect(built).toHaveLength(1);
    expect(lint).toHaveBeenCalledOnce();
    expect(log.filter((line) => line.includes('not in this clone'))).toEqual([
      'Deployed commit deadbeefcafe is not in this clone: checking trailers as a first deploy (no history); the full check still runs.',
    ]);
  });

  it('reports unknown history on stderr for JSON callers and still runs lint', async () => {
    const { deps, sha, lint } = checkedDeploy('feat: inbox\n\nChange: C-012\nTask: build inbox');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await checkDeploy(
        deps.root,
        deps.root,
        sha,
        { running: 'old', commit: 'deadbeefcafe' },
        true,
        lint,
      );
      expect(error.mock.calls).toEqual([
        [expect.stringContaining('not in this clone')],
        [expect.stringContaining('no verify script')],
      ]);
      expect(lint).toHaveBeenCalledOnce();
    } finally {
      error.mockRestore();
    }
  });

  it('refuses a running image without APE_RELEASE', async () => {
    const { deps, sha, lint } = checkedDeploy();
    await expect(
      checkDeploy(deps.root, deps.root, sha, { running: 'old' }, false, lint),
    ).rejects.toThrow(/no valid deployed commit/);
    expect(lint).not.toHaveBeenCalled();
  });

  it("sends the owner's --accept-newer-content to the server's check of published content", async () => {
    const { sent, deps } = stubbed({ running: '' });
    await deploy('ape@192.0.2.10', { identity: 'made-up-key', acceptNewerContent: true }, deps);
    expect(sent[3]?.input).toContain('ape publish check --accept-newer-content </dev/null');
  });

  it('builds from the commit under its own tag, loads it, then runs the steps; the first says how to add an Owner', async () => {
    const { sent, built, log, image, deps } = stubbed({ running: '' });
    const result = await deploy('ape@192.0.2.10', { identity: 'made-up-key' }, deps);
    const { text, source } = dockerfile(playground());
    const tag = `playground:${source}`;
    expect(built).toEqual([{ sha: SHA, text, tag, platform: 'linux/amd64' }]);
    expect(sent.map((s) => s.command)).toEqual([
      SCRIPT_COMMAND,
      LOAD_COMMAND,
      SCRIPT_COMMAND,
      SCRIPT_COMMAND,
    ]);
    expect(sent[0]?.input).toBe(stateScript('playground'));
    expect(sent[1]?.input).toBe(image);
    expect(sent[2]?.input).toBe(imageIdScript(tag));
    expect(sent[3]?.input).toBe(deployScript('playground', state, { ref: tag, untag: true }));
    expect(log.join('\n')).toContain(
      'ssh -t -i made-up-key ape@192.0.2.10 sudo docker compose -f /srv/playground/compose.yml run --rm ape owner add <email>',
    );
    expect(log).toContain(
      'The web app: https://192.0.2.10, calling the API at https://192.0.2.10.',
    );
    expect(result).toMatchObject({
      ok: true,
      result: 'deployed',
      product: 'playground',
      commit: SHA,
      image: IMAGE_ID,
      error: null,
      warnings: [],
    });
  });

  it('changes nothing on a server already running this image, and only checks health', async () => {
    const { source } = dockerfile(playground());
    const { sent, built, log, deps } = stubbed({ running: source });
    const result = await deploy('ape@192.0.2.10', { identity: 'made-up-key' }, deps);
    expect(built).toEqual([]);
    expect(sent.map((s) => s.command)).toEqual([SCRIPT_COMMAND, SCRIPT_COMMAND]);
    expect(sent[1]?.input).toBe(healthScript('playground', state));
    expect(log).toContain('ape@192.0.2.10 already runs this image: nothing to change.');
    expect(log.join('\n')).not.toContain('owner add');
    expect(result).toMatchObject({ ok: true, result: 'unchanged', image: null });
    // The orphans check doesn't run on this path: say so, never let it read as "none".
    expect(result.warnings).toEqual([{ kind: 'intake-unchecked' }]);
    expect(log.join('\n')).toContain('Warning: intake keys could not be checked.');
  });

  it('refuses tracked changes before lint, building, sending or reading the server', async () => {
    const { source } = dockerfile(playground());
    const { sent, built, log, deps } = stubbed(
      { running: source },
      { sha: 'b'.repeat(40), changed: true },
    );
    const checks = vi.fn(deps.checks);
    const result = await deploy('ape@192.0.2.10', { identity: 'made-up-key' }, { ...deps, checks });
    expect(result).toMatchObject({
      ok: false,
      result: 'refused',
      error: 'Files changed since that commit stay here: deploy ships commits only.',
    });
    expect(DEPLOY_EXIT[result.result]).toBe(2);
    expect(built).toEqual([]);
    expect(sent).toEqual([]);
    expect(checks).not.toHaveBeenCalled();
    expect(log.join('\n')).not.toContain('owner add');
  });

  it('answers how a failed deploy ended: rolled back, refused or failed, with its exit code', async () => {
    const ended = async (code: number) => {
      const { deps } = stubbed({ running: '' });
      const failing = {
        ...deps,
        remote: () => async (command: string) => {
          if (command === SCRIPT_COMMAND) throw new StepFailed('ape@192.0.2.10', code);
        },
      };
      return deploy('ape@192.0.2.10', { identity: 'made-up-key', json: true }, failing);
    };
    const rolledBack = await ended(SCRIPT_EXIT.rolledBack);
    expect(rolledBack).toMatchObject({ ok: false, result: 'rolled_back', image: IMAGE_ID });
    expect(rolledBack.error).toMatch(/previous image runs again/);
    expect((await ended(SCRIPT_EXIT.busy)).result).toBe('refused');
    expect((await ended(SCRIPT_EXIT.notApproved)).result).toBe('refused');
    expect(await ended(SCRIPT_EXIT.blocksRefused)).toMatchObject({
      result: 'refused',
      error: expect.stringMatching(/would break with the new release/),
    });
    expect(await ended(SCRIPT_EXIT.devTooling)).toMatchObject({
      result: 'refused',
      error: expect.stringMatching(/holds a coding agent or development tooling/),
    });
    expect((await ended(SCRIPT_EXIT.rollbackFailed)).error).toMatch(/look at the server now/);
    expect(await ended(SCRIPT_EXIT.firstFailed)).toMatchObject({
      result: 'failed',
      error: expect.stringMatching(
        /nothing of the product runs now, and the next deploy is a first deploy again/,
      ),
    });
    expect(await ended(SCRIPT_EXIT.failed)).toMatchObject({
      result: 'failed',
      error: 'A step on ape@192.0.2.10 failed (exit code 1); see above.',
    });
    expect(Object.keys(rolledBack)).toEqual([
      'ok',
      'result',
      'product',
      'commit',
      'image',
      'systemPackages',
      'error',
      'warnings',
      'ms',
    ]);
    const codes = ['deployed', 'unchanged', 'failed', 'rolled_back', 'refused'] as const;
    expect(codes.map((r) => DEPLOY_EXIT[r])).toEqual([0, 0, 1, 1, 2]);
  });

  it("builds each container's image from its folder of the commit and ships them together", async () => {
    const shop = containerProduct();
    const { sent, built, folders, saved, deps } = stubbed(
      { running: '', services: 'api cache caddy counter postgres redis worker' },
      undefined,
      shop,
    );
    const result = await deploy('ape@192.0.2.10', { identity: 'made-up-key' }, deps);
    expect(result).toMatchObject({ ok: true, result: 'deployed', product: 'shop' });
    const tag = built[0]?.tag as string;
    const source = tag.replace('shop:', '');
    expect(folders).toEqual([
      {
        folder: 'services/counter',
        tag: `shop-counter:${source}`,
        labels: { 'ape.product': 'shop', 'ape.source': source },
      },
    ]);
    expect(saved).toEqual([[tag, `shop-counter:${source}`]]);
    const steps = sent.at(-1)?.input as string;
    expect(steps).toContain(`for c in counter; do docker tag "shop-$c:${source}" "shop-$c"; done`);
  });

  it('refuses, changing nothing, a server whose stack setup wrote for other processes', async () => {
    const shop = containerProduct();
    const { sent, built, deps } = stubbed(
      { running: '', services: 'api caddy postgres redis worker old' },
      undefined,
      shop,
    );
    const result = await deploy('ape@192.0.2.10', { identity: 'made-up-key', json: true }, deps);
    expect(result).toMatchObject({ ok: false, result: 'refused' });
    expect(result.error).toBe(
      'ape@192.0.2.10 runs other processes than buffcore.config.ts declares (counter, cache declared but not on the server; old on the server but no longer declared): run ape server setup there again, then deploy. Nothing was changed.',
    );
    expect(DEPLOY_EXIT[result.result]).toBe(2);
    expect(built).toEqual([]);
    expect(sent).toHaveLength(1);
  });

  it("refuses, changing nothing, a server whose web server doesn't serve the web app yet", async () => {
    const { sent, built, deps } = stubbed({ running: '' });
    const old = {
      ...deps,
      read: () => async (command: string, input: string) => {
        sent.push({ command, input });
        return `${answer().replace('web=yes\n', '')}console=${playgroundConsole}\n`;
      },
    };
    const result = await deploy('ape@192.0.2.10', { identity: 'made-up-key' }, old);
    expect(result).toMatchObject({ ok: false, result: 'refused' });
    expect(result.error).toMatch(
      /doesn't serve the web app yet .*run ape server setup there again/,
    );
    expect(built).toEqual([]);
    expect(sent).toHaveLength(1);
  });

  it('refuses a destination that ssh would read as an option', async () => {
    const result = await deploy('-oProxyCommand=x', {});
    expect(result).toMatchObject({
      ok: false,
      result: 'failed',
      error: expect.stringMatching(/not an SSH destination/),
    });
  });
});
