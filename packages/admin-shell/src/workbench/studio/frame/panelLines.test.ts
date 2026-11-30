import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isPrivateTarget, isRedactedTarget } from './panelLines.ts';

/**
 * One sample path per entry of LINKED_SECRETS (packages/cli/src/commands/ui/chat/linked.ts), the
 * studio's own deny list for linked reads. The CLI list is read below, so a new entry with no
 * sample fails here until the panel hides it too.
 */
const SAMPLES: Record<string, string> = {
  '**/.env*': 'C:/Users/me/BuffCore/.envrc',
  '**/.secrets/**': 'C:/Users/me/BuffCore/.secrets/prod.json',
  '**/*.pem': 'C:/Users/me/BuffCore/certs/site.pem',
  '**/*.key': 'C:/Users/me/BuffCore/certs/site.key',
  '**/*.p12': 'C:/Users/me/BuffCore/certs/site.p12',
  '**/*.pfx': 'C:/Users/me/BuffCore/certs/site.pfx',
  '**/id_rsa*': 'C:/Users/me/BuffCore/ssh/id_rsa.pub',
  '**/id_ed25519*': 'C:/Users/me/BuffCore/ssh/id_ed25519',
  '**/*.dump': 'C:/Users/me/BuffCore/backups/prod.dump',
  '**/*.db': 'C:/Users/me/BuffCore/data/app.db',
  '**/*.sqlite': 'C:/Users/me/BuffCore/data/dev.sqlite',
  '**/.git/**': 'C:/Users/me/BuffCore/.git/config',
};

const linkedSource = readFileSync(
  resolve(import.meta.dirname, '../../../../../cli/src/commands/ui/chat/linked.ts'),
  'utf8',
);
const listed = [
  ...(/LINKED_SECRETS = \[([\s\S]*?)\]/.exec(linkedSource)?.[1] ?? '').matchAll(/'([^']+)'/g),
].map((match) => match[1] as string);

describe('the panel hides every linked-read secret', () => {
  it('knows the CLI list', () => {
    expect(listed.length).toBeGreaterThan(0);
    expect(Object.keys(SAMPLES).sort()).toEqual([...listed].sort());
  });

  it.each(Object.entries(SAMPLES))('hides %s', (_pattern, path) => {
    expect(isPrivateTarget([path])).toBe(true);
    expect(isPrivateTarget([path.replaceAll('/', '\\')])).toBe(true);
  });

  it.each(['.envrc', '.env_local', '.environment', '.env', 'a/.git/HEAD', 'a\\.git\\HEAD'])(
    'hides %s',
    (path) => expect(isPrivateTarget([path])).toBe(true),
  );

  it('leaves an ordinary path alone', () => {
    expect(isPrivateTarget(['design/welcome.md', 'docs/gitignore.md'])).toBe(false);
  });
});

describe('the panel spots what the CLI redacted', () => {
  it.each(['[redacted]', '[email]', '[key]', '[token]', '[jwt]', '[number]'])('spots %s', (mark) =>
    expect(isRedactedTarget([`run ${mark} now`])).toBe(true),
  );

  it('leaves an ordinary command alone', () => {
    expect(isRedactedTarget(['pnpm verify', 'ls [abc]'])).toBe(false);
  });
});
