// "Keep without that line" only where every finding is a single-line secret: a file with any key
// block (a key, a pasted certificate, joined or bundled blocks, or a key beside a token) can only be
// left out, on the chat's route too; the cut drops exactly the flagged lines, in linear time, and a
// zip's entry or a Word file and its copy are never cut.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Chat } from '@buffcore/contracts/workbench';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addSources } from './commands/plan-sources/add.ts';
import { SourcesRefused } from './commands/plan-sources/messages.ts';
import { uploadSources } from './commands/ui/chat/sources-route.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { makeDocx, makeZip } from './test/zip-fixture.ts';

/** Samples are put together from parts, so this file does not trip the secret check it uses. */
const s = (...parts: string[]) => parts.join('');
const dirs: string[] = [];
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'ape-sources-cut-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});
const dash = '-'.repeat(5);
const block = (kind: string, lines: string[]) =>
  `${dash}BEGIN ${kind}${dash}\n${lines.join('\n')}\n${dash}END ${kind}${dash}`;
const rsa = block(s('RSA PRI', 'VATE KEY'), ['MIIEpAIBAAKCAQEA1SECRETBODY', 'QWERTYSECRETBODY2']);
const ec = block(s('EC PRI', 'VATE KEY'), ['MIIBODY2AAAA']);
const cert = block('CERTIFICATE', ['CERTBODYAAAA']);
const token = s('AK', 'IA', 'Q'.repeat(16));
const refusal = (run: () => unknown) => {
  try {
    run();
  } catch (cause) {
    if (cause instanceof SourcesRefused) return cause;
  }
  throw new Error('not refused');
};
const file = (text: string) => [{ path: 'k.txt', bytes: Buffer.from(text) }];

describe('keeping a file without its secret lines', () => {
  it('keeps a file with one single-line token without exactly that line', () => {
    const root = temp();
    const text = `one\naws=${token}\nthree`;
    expect(refusal(() => addSources(root, file(text))).secret).toMatchObject({
      line: 2,
      cut: true,
    });
    addSources(root, file(text), ['k.txt']);
    expect(readFileSync(join(root, 'plan/sources/k.txt'), 'utf8')).toBe('one\nthree');
  });

  it('offers only leaving out a file with a key block: a key with a certificate, joined, bundled, beside a token', () => {
    vi.stubEnv('LC_ALL', 'en');
    const layouts = [
      `top\n${rsa.replace('QWERTY', `${cert}\nQWERTY`)}\ntail`, // a certificate pasted into a key
      `top\n${rsa}${ec}\ntail`, // two keys joined on one line
      `top\n${cert}${rsa}\ntail`, // a certificate and key bundle
      `top\naws=${token}\n${rsa}\ntail`, // a single-line token and a key block
    ];
    for (const layout of layouts) {
      const root = temp();
      expect(refusal(() => addSources(root, file(layout))).secret).toMatchObject({ cut: false });
      expect(() => addSources(root, file(layout), ['k.txt'])).toThrow(/can only be left out/);
      expect(existsSync(join(root, 'plan/sources/k.txt'))).toBe(false);
    }
  });

  it('cuts many single-line findings in linear time', () => {
    const root = temp();
    const lines = Array.from({ length: 40_000 }, (_, at) =>
      at % 2 ? `aws=${token}` : `line ${at}`,
    );
    const started = performance.now();
    addSources(root, file(lines.join('\n')), ['k.txt']);
    expect(performance.now() - started).toBeLessThan(1000);
    const kept = readFileSync(join(root, 'plan/sources/k.txt'), 'utf8').split('\n');
    expect(kept).toHaveLength(20_000);
    expect(kept.some((line) => line.includes(token))).toBe(false);
  });

  it('offers no cut for a zip’s entry, a Word file or its copy, or a key block, on the chat’s route too', async () => {
    const root = temp();
    vi.stubEnv('LC_ALL', 'en');
    const zip = makeZip([{ path: 'a.txt', data: `aws=${token}` }]);
    const inZip = refusal(() => addSources(root, [{ path: 'chat.zip', bytes: zip }]));
    expect(inZip.secret).toMatchObject({ path: 'chat/a.txt', cut: false });
    expect(() => addSources(root, [{ path: 'chat.zip', bytes: zip }], ['chat/a.txt'])).toThrow(
      /can only be left out/,
    );
    const docx = makeDocx();
    for (const cut of ['spec.docx', 'spec.docx.md'])
      expect(() => addSources(root, [{ path: 'spec.docx', bytes: docx }], [cut])).toThrow(
        /can only be left out/,
      );
    const chat = { id: 'c1', work: 'planning', messages: [] } as unknown as Chat;
    const post = (files: { path: string; data: string }[], cut: string[]) =>
      uploadSources(root, chat, { body: async () => ({ files, cut }) } as unknown as UiRequest);
    const base64 = (value: string | Buffer) => Buffer.from(value).toString('base64');
    expect((await post([{ path: 'spec.docx', data: base64(docx) }], ['spec.docx.md'])).status).toBe(
      400,
    );
    expect((await post([{ path: 'k.txt', data: base64(`a\n${rsa}`) }], ['k.txt'])).status).toBe(
      400,
    );
    expect(existsSync(join(root, 'plan/sources/spec.docx'))).toBe(false);
    expect(existsSync(join(root, 'plan/sources/k.txt'))).toBe(false);
  });

  it('checks a long run of dashes in linear time, refused or cut', () => {
    const root = temp();
    const text = `aws=${token}\n${'-'.repeat(1_000_000)}`;
    const started = performance.now();
    expect(refusal(() => addSources(root, file(text))).secret).toMatchObject({ cut: true });
    addSources(root, file(text), ['k.txt']);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(readFileSync(join(root, 'plan/sources/k.txt'), 'utf8')).toBe('-'.repeat(1_000_000));
  });
});
