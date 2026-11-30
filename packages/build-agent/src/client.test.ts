// The client and the bin against an agent on fake tools: exit 0 made (files downloaded), 1 failed,
// 2 couldn't run.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { archiveOf } from './client.ts';
import { main } from './main.ts';
import { type Fake, fakeTools, startAgent, TOKEN } from './test/fake.ts';

let fake: Fake;
let agent: Awaited<ReturnType<typeof startAgent>>;
let dir = '';
let said = '';
const write = (text: string) => {
  said += text;
};
const env = () => ({
  BUILD_AGENT_URL: agent.url,
  BUILD_AGENT_TOKEN: TOKEN,
  MY_SECRET: 'shh-its-a-secret',
});

beforeEach(async () => {
  fake = fakeTools();
  agent = await startAgent(fake);
  dir = await mkdtemp(join(tmpdir(), 'build-agent-client-'));
  said = '';
  await writeFile(join(dir, 'src.tar'), 'tar bytes');
});
afterEach(() => new Promise((resolve) => agent.server.close(resolve)));

const submit = (...args: string[]) =>
  main(['submit', join(dir, 'src.tar'), '--out', join(dir, 'out'), ...args], env(), write);

describe('build-agent submit', () => {
  it('exits 0 with the files downloaded, having followed the log', async () => {
    const code = await submit(
      '--engine',
      'simulator',
      '--env',
      'A=b=c',
      '--secret',
      'MY_SECRET',
      '--build-number',
      '7',
    );
    expect(code).toBe(0);
    expect(readFileSync(join(dir, 'out', 'App.app.zip'), 'utf8')).toBe('zip');
    expect(JSON.parse(readFileSync(join(dir, 'out', 'build.json'), 'utf8'))).toMatchObject({
      version: '1.2.3',
    });
    expect(said).toContain('** BUILD SUCCEEDED **');
    expect(said).toContain('The build is made:');
    expect(said).not.toContain('shh-its-a-secret');
    expect(fake.calls[0]?.env).toMatchObject({
      A: 'b=c',
      MY_SECRET: 'shh-its-a-secret',
      BUILD_NUMBER: '7',
    });
  });

  it('says where it waits in line', async () => {
    const release = fake.hold('pnpm');
    const first = submit('--engine', 'simulator');
    await new Promise((resolve) => setTimeout(resolve, 50));
    const second = main(
      [
        'submit',
        join(dir, 'src.tar'),
        '--engine',
        'eas-local',
        '--profile',
        'preview',
        '--app',
        '.',
        '--out',
        join(dir, 'b'),
      ],
      env(),
      write,
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(said).toContain('Waiting: number 1 in line.');
    release();
    expect(await Promise.all([first, second])).toEqual([0, 0]);
    expect(existsSync(join(dir, 'b', 'App.ipa'))).toBe(true);
  }, 15_000);

  it('exits 1 when the build fails, saying why', async () => {
    fake.fails.xcodebuild = { code: 65, said: 'error: it broke\n' };
    expect(await submit('--engine', 'simulator')).toBe(1);
    expect(said).toContain(
      'The build failed: xcodebuild failed with exit code 65.\n  error: it broke',
    );
    expect(existsSync(join(dir, 'out'))).toBe(false);
  });

  it('exits 2 when it can’t run: usage, token, parameters, no answer', async () => {
    expect(await main([], {}, write)).toBe(2);
    expect(await main(['submit', dir], {}, write)).toBe(2);
    expect(said).toMatch(/BUILD_AGENT_URL and BUILD_AGENT_TOKEN/);
    const wrong = { ...env(), BUILD_AGENT_TOKEN: 'another-token-of-at-least-32-chars' };
    expect(await main(['submit', join(dir, 'src.tar')], wrong, write)).toBe(2);
    expect(said).toContain('The build agent refused (401)');
    expect(await submit('--engine', 'cloud')).toBe(2);
    expect(said).toContain('refused (400): engine must be');
    expect(await submit('--env', 'NOVALUE')).toBe(2);
    expect(await submit('--secret', 'NOT_SET')).toBe(2);
    expect(said).toContain('Not in the environment: NOT_SET.');
    const gone = { ...env(), BUILD_AGENT_URL: 'http://127.0.0.1:9' };
    expect(await main(['submit', join(dir, 'src.tar')], gone, write)).toBe(2);
    expect(said).toContain("didn't answer");
    expect(await submit('--engine', 'simulator', '--no-such-flag')).toBe(2);
    expect(fake.calls).toEqual([]);
  });
});

describe('the archive', () => {
  it('is a file as it is, or a folder’s commit', async () => {
    expect(archiveOf(join(dir, 'src.tar'), dir)).toEqual({ file: join(dir, 'src.tar') });
    const repo = await mkdtemp(join(tmpdir(), 'build-agent-repo-'));
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.test', ...args], {
        cwd: repo,
        encoding: 'utf8',
      }).trim();
    expect(() => archiveOf(repo, dir)).toThrow(/git archive failed/);
    git('init', '-q');
    await writeFile(join(repo, 'package.json'), '{}');
    git('add', '.');
    git('commit', '-q', '-m', 'app');
    const made = archiveOf(repo, dir);
    expect(made).toEqual({ file: join(dir, 'source.tar'), commit: git('rev-parse', 'HEAD') });
    expect(readFileSync(made.file).includes('package.json')).toBe(true);
  });
});

describe('build-agent serve', () => {
  it('serves with the data folder’s token, and refuses a short one', async () => {
    const data = await mkdtemp(join(tmpdir(), 'build-agent-serve-'));
    expect(await main(['serve', '--data', data], { BUILD_AGENT_TOKEN: 'short' }, write)).toBe(2);
    expect(said).toContain('at least 32 characters');
    expect(await main(['serve', '--data', data], {}, write)).toBe(2);
    await writeFile(join(data, 'token'), `${TOKEN}\n`);
    expect(
      await main(['serve', '--data', data, '--port', '0', '--host', '127.0.0.1'], {}, write),
    ).toBe(0);
    expect(said).toContain('The build agent listens on 127.0.0.1:0');
  });
});
