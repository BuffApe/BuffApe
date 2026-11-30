import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { scan } from './commands/check-public.ts';
import { checkSecrets, findSecrets, secretHits } from './commands/check-secrets.ts';

/** Samples are put together from parts, so this file does not trip the check it tests. */
const s = (...parts: string[]) => parts.join('');
const liveKey = s('sk_', 'live_', '4eC39HqLyjWDarjtT1zdp7dc');

const flagged: [rule: RegExp, line: string][] = [
  [/private key/, s('-----BEGIN ', 'RSA PRIVATE KEY-----')],
  [/Anthropic/, s('ANTHROPIC_API_KEY=sk-ant-', 'api03-', 'a'.repeat(40))],
  [/Stripe/, s('const stripe = "', liveKey, '"')],
  [/Stripe/, s('rk_', 'live_', 'b'.repeat(24))],
  [/password in a URL/, s('DATABASE_URL=postgres://app:', 'hunter2@db.acme-prod.com:5432/app')],
  [/password in a URL/, s('redis://:', 'tops3cret@redis-1.cloud.acme.io')],
  [/password in a URL/, s('https://bot:', 'gh-pass@github.com/acme/app.git')],
  [/password in a URL/, s('amqp://app:', 'pw@10.', '0.0.5:5672')],
];

const allowed = [
  s('a test-mode key sk_', 'test_', '4eC39HqLyjWDarjtT1zdp7dc'),
  s('a publishable key pk_', 'live_', '51H8x2eC39HqLyjWDarjtT1zdp7dc'),
  'the Turnstile site key 0x4AAAAAAADnPIDROrmt1Wwj and its test key 1x00000000000000000000AA',
  'a short fake sk-ant-test-product-key',
  s('postgres://shop:', 'shop-dev@localhost:5432/shop'),
  s('postgres://u:', 'p@127.0.0.1/db and postgres://u:', 'p@[::1]:5432/db'),
  s('postgres://app:', 'secret@postgres:5432/app (a container)'),
  s('postgres://app:', 'secret@db.internal:5432/app'),
  s('https://someone:', 'secret@publisher.example/feed and http://u:', 'p@db.test'),
  s('https://u:', 'p@www.example.com/ and http://u:', 'p@192.0.2.10/'),
  s('postgres://$', '{user}:$', '{password}@db.acme.com/app'),
  s('postgres://app:', '****@db.acme.com/app and postgres://app:', '<password>@db.acme.com'),
  'https://claude.ai/cb#fragment and http://localhost:3000/path',
];

describe('ape check secrets: the rules', () => {
  it.each(flagged)('flags %s', (rule, line) => {
    const hits = secretHits(`fine\n${line}\n`);
    expect(hits).toEqual([{ line: 2, rule: expect.stringMatching(rule) }]);
  });

  it.each(allowed)('passes: %s', (line) => {
    expect(secretHits(line)).toEqual([]);
  });

  it('passes a match that is part of an allowed value, and nothing else', () => {
    const line = s('one ', liveKey, ' and another sk_', 'live_', 'c'.repeat(20));
    expect(secretHits(line, [liveKey])).toEqual([{ line: 1, rule: 'Stripe live key' }]);
    expect(secretHits(line, [liveKey, s('sk_', 'live_', 'c'.repeat(20))])).toEqual([]);
  });

  it('are ape check public’s too', () => {
    expect(scan('a.md', s('postgres://app:', 'hunter2@db.acme-prod.com'))).toEqual([
      'a.md:1: password in a URL',
    ]);
  });
});

describe('ape check secrets in a repository', () => {
  let dir = '';
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    process.exitCode = undefined;
    vi.restoreAllMocks();
  });

  const repo = (files: Record<string, string>) => {
    dir = mkdtempSync(join(tmpdir(), 'ape-secrets-'));
    execFileSync('git', ['init', '-q'], { cwd: dir });
    writeFileSync(join(dir, '.gitignore'), '.env\n');
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(join(dir, path, '..'), { recursive: true });
      writeFileSync(join(dir, path), content);
    }
  };

  it('names the file, the line and the rule of what git lists, never the value', () => {
    repo({
      'apps/api/src/pay.ts': s('ok\nconst key = "', liveKey, '";\n'),
      '.env': s('STRIPE_KEY=', liveKey, '\n'),
      'infra/server.pem': 'nothing\n',
      'docs/a.md': s('at 10.', '0.0.1, which only check public minds\n'),
    });
    const hits = findSecrets(dir);
    expect(hits.sort()).toEqual([
      'apps/api/src/pay.ts:2: Stripe live key',
      'infra/server.pem: a secret or data file, by its name',
    ]);
    expect(hits.join('\n')).not.toContain(liveKey.slice(8));
  });

  it('passes the values secrets-allow.txt lists, one a line, # for notes', () => {
    repo({
      'apps/api/src/pay.test.ts': s('const fake = "', liveKey, '";\n'),
      'secrets-allow.txt': s('# A fake for the payment tests.\n\n  ', liveKey, '  \n'),
    });
    expect(findSecrets(dir)).toEqual([]);
  });

  it('fails the command naming each hit and the allowlist, and stays quiet when clear', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    repo({ 'docs/a.md': 'all clear\n' });
    checkSecrets(dir);
    expect([process.exitCode, error.mock.calls.length]).toEqual([undefined, 0]);

    writeFileSync(join(dir, 'docs/b.md'), s('-----BEGIN ', 'PRIVATE KEY-----\n'));
    checkSecrets(dir);
    expect(process.exitCode).toBe(1);
    expect(String(error.mock.calls[0]?.[0])).toMatch(
      /docs\/b\.md:1: private key block[\s\S]*secrets-allow\.txt/,
    );
  });
});
