import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const TOP = join(import.meta.dirname, '..', '..', '..');
const guides = ['GETTING_STARTED', 'TUTORIAL'];
const codes = ['zh-CN', 'ja', 'ko', 'fr', 'pt-BR', 'tr', 'ru'];

/**
 * The English guide's hash: the first 8 hex characters of the SHA-256 of its bytes,
 * with every CRLF line ending turned into LF first (so a Windows checkout hashes the same).
 */
function englishHash(guide: string) {
  const bytes = readFileSync(join(TOP, 'docs', `${guide}.md`), 'utf8').replace(/\r\n/g, '\n');
  return createHash('sha256').update(bytes, 'utf8').digest('hex').slice(0, 8);
}

/** The hash the blockquote under the title names, as `[docs/<guide>.md](<guide>.md) … <hash>`. */
function namedHash(guide: string, text: string) {
  const quote = text.split(/\r?\n/).find((line) => line.startsWith('> '));
  if (!quote?.includes(`[docs/${guide}.md](${guide}.md)`)) return undefined;
  return /(?<![0-9a-z])([0-9a-f]{8})(?![0-9a-z])/.exec(quote)?.[1];
}

describe('the two guides in seven languages', () => {
  for (const guide of guides)
    for (const code of codes)
      it(`docs/${guide}.${code}.md exists and translates the current English guide`, () => {
        const path = join(TOP, 'docs', `${guide}.${code}.md`);
        expect(existsSync(path), path).toBe(true);
        const text = readFileSync(path, 'utf8');
        expect(text.startsWith('# '), `${path} opens with its title`).toBe(true);
        const hash = namedHash(guide, text);
        expect(hash, `${path} names the hash of docs/${guide}.md`).toBeDefined();
        expect(
          hash,
          `${path} is stale: re-translate from the English guide, then update the hash`,
        ).toBe(englishHash(guide));
      });

  it('opens each English guide with a language bar that links all seven translations', () => {
    for (const guide of guides) {
      const opening = readFileSync(join(TOP, 'docs', `${guide}.md`), 'utf8').split(/\r?\n/, 5);
      const bar = opening.find((line) => line.startsWith('**English** · ')) ?? '';
      for (const code of codes) expect(bar, guide).toContain(`](${guide}.${code}.md)`);
    }
  });
});
