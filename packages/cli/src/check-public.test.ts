import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkPublic, findPublicLeaks, scan } from './commands/check-public.ts';
import { isSkipped } from './commands/check-secrets.ts';

/** Samples are put together from parts, so this file does not trip the check it tests. */
const s = (...parts: string[]) => parts.join('');

const flagged: [rule: RegExp, line: string][] = [
  [/private IPv4/, s('host 10.', '1.2.3')],
  [/private IPv4/, s('host 172.', '16.0.1 and 172.', '31.255.255')],
  [/private IPv4/, s('https://192.', '168.0.10/health')],
  [/sibling repository/, s('[BuffApe](.', './BuffApe)')],
  [/sibling repository/, s('see .', './BuffApe/docs/ROADMAP.md')],
  [/sibling repository/, s('see .', '.\\BuffApe\\docs')],
  [/claude\.ai artifact/, s('https://claude.ai/', 'artifact/abc123')],
  [/private key/, s('-----BEGIN ', 'OPENSSH PRIVATE KEY-----')],
  [/private key/, s('-----BEGIN ', 'PRIVATE KEY-----')],
  [/Anthropic/, s('key sk-ant-', 'api03-', 'a'.repeat(40))],
  [/GitHub/, s('token gh', 'p_', 'a'.repeat(36))],
  [/AWS/, s('id AK', 'IA', 'ABCDEFGHIJKLMNOP')],
  [/Slack/, s('xo', 'xb-', '1234567890-abcdef')],
  [/OpenAI/, s('OPENAI_API_KEY=sk-', 'proj-', 'a1'.repeat(24))],
  [/Google API/, s('key AI', 'za', 'Sy', 'b'.repeat(33))],
  [/Stripe/, s('sk_', 'live_', '4eC39HqLyjWDarjtT1zdp7dc')],
  [/npm auth/, s('//registry.example.test/:_auth', 'Token=', 'npm_abcdef')],
  [/ssh folder/, s('identity ~/.', 'ssh/id_ed25519')],
];

const allowed = [
  'documentation ranges 192.0.2.10, 198.51.100.7 and 203.0.113.9',
  'loopback 127.0.0.1 and 0.0.0.0',
  s('just outside 172.', '15.0.1 and 172.', '32.0.1'),
  s('a version 1.10.', '10.10 is not an address'),
  'the sibling ../BuffCore that ape link uses',
  'BuffApe is named in words',
  'https://claude.ai/code and https://claude.ai/chat',
  'a test key sk-ant-test-product-key',
  'a test key sk-test-openai and sk_test_stripe',
  s('printf "%s:_auth', 'Token=%s"'),
  s('//registry/:_auth', 'Token=$', '{NPM_TOKEN}'),
  s('_auth', 'Token=$NPM_TOKEN'),
  'ssh -i made-up-key ape@192.0.2.10',
];

describe('ape check public', () => {
  it.each(flagged)('flags %s', (rule, line) => {
    const hits = scan('docs/x.md', `fine\n${line}\n`);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatch(/^docs\/x\.md:2: /);
    expect(hits[0]).toMatch(rule);
  });

  it.each(allowed)('passes: %s', (line) => {
    expect(scan('docs/x.md', line)).toEqual([]);
  });

  it('skips binary files, the lockfile and files with a NUL byte', () => {
    expect(isSkipped('apps/x/snapshots/a.PNG')).toBe(true);
    expect(isSkipped('fonts/a.woff2')).toBe(true);
    expect(isSkipped('pnpm-lock.yaml')).toBe(true);
    expect(isSkipped('templates/product/pnpm-lock.yaml')).toBe(true);
    expect(isSkipped('data/blob', Buffer.from([65, 0, 66]))).toBe(true);
    expect(isSkipped('docs/x.md', Buffer.from('text'))).toBe(false);
  });

  describe('in a repository', () => {
    let dir = '';
    afterEach(() => {
      rmSync(dir, { recursive: true, force: true });
      process.exitCode = undefined;
      vi.restoreAllMocks();
    });

    const repo = (files: Record<string, string | Buffer>) => {
      dir = mkdtempSync(join(tmpdir(), 'ape-public-'));
      execFileSync('git', ['init', '-q'], { cwd: dir });
      writeFileSync(join(dir, '.gitignore'), 'ignored/\n');
      for (const [path, content] of Object.entries(files)) {
        mkdirSync(join(dir, path, '..'), { recursive: true });
        writeFileSync(join(dir, path), content);
      }
    };

    it('reads the files git lists, not the ignored ones, and says file:line: rule', () => {
      repo({
        'docs/a.md': s('ok\nat 10.', '0.0.5\n'),
        'ignored/b.md': s('at 10.', '0.0.6\n'),
        'pnpm-lock.yaml': s('at 10.', '0.0.7\n'),
        'pic.png': Buffer.from(s('at 10.', '0.0.8\n')),
        'blob.dat': Buffer.concat([Buffer.from([0]), Buffer.from(s('at 10.', '0.0.9\n'))]),
      });
      expect(findPublicLeaks(dir)).toEqual([expect.stringMatching(/^docs\/a\.md:2: private IPv4/)]);
    });

    it('flags secret and data files by their name, whatever they hold', () => {
      repo({
        '.env': 'APE_ENV=development\n',
        'apps/api/.env.production': 'APE_ENV=production\n',
        'apps/api/.env.example': 'APE_ENV=development\n',
        'infra/server.pem': 'nothing\n',
        'backups/prod.dump': 'nothing\n',
        '.secrets/token': 'nothing\n',
        'docs/keys.md': 'about keys\n',
      });
      expect(findPublicLeaks(dir).sort()).toEqual([
        '.env: a secret or data file, by its name',
        '.secrets/token: a secret or data file, by its name',
        'apps/api/.env.production: a secret or data file, by its name',
        'backups/prod.dump: a secret or data file, by its name',
        'infra/server.pem: a secret or data file, by its name',
      ]);
    });

    it('fails the command when it finds anything, and stays quiet when it finds nothing', () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      repo({ 'docs/a.md': 'all clear\n' });
      checkPublic(dir);
      expect([process.exitCode, error.mock.calls.length]).toEqual([undefined, 0]);

      writeFileSync(join(dir, 'docs/b.md'), s('at 192.', '168.1.1\n'));
      checkPublic(dir);
      expect(process.exitCode).toBe(1);
      expect(String(error.mock.calls[0]?.[0])).toContain('docs/b.md:1: private IPv4');
    });
  });
});
