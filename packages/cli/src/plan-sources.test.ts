import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addSources, sourcePath } from './commands/plan-sources/add.ts';
import { documentMarkdown, docxMarkdown } from './commands/plan-sources/docx.ts';
import { planSourcesAdd } from './commands/plan-sources/index.ts';
import { MAX_SOURCE_FILES } from './commands/plan-sources/limits.ts';
import { SourcesRefused } from './commands/plan-sources/messages.ts';
import { readZip, ZipRefused } from './commands/plan-sources/zip.ts';
import { makeDocx, makeZip } from './test/zip-fixture.ts';

/** Samples are put together from parts, so this file does not trip the secret check it uses. */
const s = (...parts: string[]) => parts.join('');
const dirs: string[] = [];
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'ape-sources-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  process.exitCode = undefined;
  vi.restoreAllMocks();
});
const write = (path: string, data: string | Buffer) => {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, data);
};
const sources = (root: string) => join(root, 'plan', 'sources');
const refusal = (run: () => unknown) => {
  try {
    run();
  } catch (cause) {
    expect(cause).toBeInstanceOf(SourcesRefused);
    return (cause as Error).message;
  }
  throw new Error('not refused');
};

function idea(): string {
  const dir = join(temp(), 'my-idea');
  write(join(dir, 'brief.md'), '# A pet sitter app\n');
  write(join(dir, 'research.pdf'), '%PDF-1.4 fake');
  write(join(dir, 'spec.docx'), makeDocx());
  write(join(dir, 'mockups', 'home.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0]));
  write(join(dir, 'chat.zip'), makeZip([{ path: 'export/notes.txt', data: 'Ideas from a chat' }]));
  write(join(dir, 'model.sketch'), 'binary-ish');
  write(join(dir, '.git', 'HEAD'), 'ref');
  write(join(dir, 'node_modules', 'x', 'index.js'), '');
  write(join(dir, '.hidden'), 'x');
  return dir;
}

describe('ape plan sources add', () => {
  it('fills plan/sources/ with the tree, unpacks the zip and gives the Word file a Markdown copy', () => {
    const root = temp();
    const lines: string[] = [];
    const folder = idea();
    expect(planSourcesAdd([folder], { root, log: (line) => lines.push(line) })).toBe(true);
    const base = join(sources(root), 'my-idea');
    for (const file of [
      'brief.md',
      'research.pdf',
      'spec.docx',
      'spec.docx.md',
      'mockups/home.png',
      'chat/export/notes.txt',
      'model.sketch',
    ])
      expect(existsSync(join(base, file)), file).toBe(true);
    expect(existsSync(join(base, 'chat.zip'))).toBe(false);
    expect(existsSync(join(base, '.git'))).toBe(false);
    expect(existsSync(join(base, 'node_modules'))).toBe(false);
    expect(readFileSync(join(base, 'spec.docx.md'), 'utf8')).toBe(
      '# Pet sitter app\n\n## Who it is for\n\nOwners & sitters\tnearby\n\n- Book a visit\n',
    );
    const text = lines.join('\n');
    expect(text).toContain('Added 7 files');
    expect(text).toMatch(/Kept, not read: my-idea\/model\.sketch/);
    expect(text).toMatch(/Skipped.*my-idea\/\.git.*my-idea\/\.hidden.*my-idea\/node_modules/);
  });

  it('refuses a secret with its file and line, never the value, and writes nothing', () => {
    const root = temp();
    const key = s('AK', 'IA', 'Q'.repeat(16));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const message = refusal(() =>
      addSources(root, [
        { path: 'ok.md', bytes: Buffer.from('fine') },
        { path: 'notes.md', bytes: Buffer.from(`one\naws=${key}\n`) },
      ]),
    );
    expect(message).toContain('notes.md, line 2');
    expect(message).toContain('AWS access key');
    expect(message).not.toContain(key);
    expect(existsSync(sources(root))).toBe(false);
    const dir = temp();
    write(join(dir, 'server.pem'), 'x');
    expect(planSourcesAdd([join(dir, 'server.pem')], { root })).toBe(false);
    expect(process.exitCode).toBe(1);
    expect(error.mock.calls[0]?.[0]).toContain('secret by its name');
  });

  it('refuses paths that escape, inside a zip too', () => {
    const root = temp();
    for (const path of ['../up.md', '/abs.md', 'C:/x.md', 'a//b.md', 'a/../../b.md'])
      expect(() => sourcePath(path)).toThrow(SourcesRefused);
    const zip = makeZip([{ path: '../../evil.txt', data: 'x' }]);
    expect(refusal(() => addSources(root, [{ path: 'a.zip', bytes: zip }]))).toContain(
      'would land outside its folder',
    );
    expect(existsSync(sources(root))).toBe(false);
  });

  it('refuses zip bombs before unpacking: too many files, a declared size past the cap, a lying size', () => {
    const many = makeZip(
      Array.from({ length: MAX_SOURCE_FILES + 1 }, (_, i) => ({ path: `f${i}.txt`, data: 'x' })),
    );
    expect(() => readZip(many, { files: 200, bytes: 1e9 })).toThrow(ZipRefused);
    const big = makeZip([{ path: 'big.txt', data: 'x', size: 60 * 1024 * 1024 }]);
    const root = temp();
    expect(refusal(() => addSources(root, [{ path: 'big.zip', bytes: big }]))).toContain(
      'at most 50 MB',
    );
    const liar = makeZip([{ path: 'liar.txt', data: Buffer.alloc(100_000), size: 10 }]);
    expect(refusal(() => addSources(root, [{ path: 'liar.zip', bytes: liar }]))).toContain(
      'isn’t a zip that can be opened',
    );
    expect(refusal(() => addSources(root, [{ path: 'bad.zip', bytes: Buffer.from('no') }]))).toBe(
      'bad.zip isn’t a zip that can be opened. Nothing was added.',
    );
    expect(existsSync(sources(root))).toBe(false);
  });

  it('counts what plan/sources/ already holds against the caps', () => {
    const root = temp();
    for (let i = 0; i < MAX_SOURCE_FILES - 1; i++) write(join(sources(root), `n${i}.md`), 'x');
    expect(
      refusal(() =>
        addSources(root, [
          { path: 'a.md', bytes: Buffer.from('a') },
          { path: 'b.md', bytes: Buffer.from('b') },
        ]),
      ),
    ).toBe('plan/sources/ holds at most 200 files; this would make 201. Nothing was added.');
    expect(addSources(root, [{ path: 'n0.md', bytes: Buffer.from('again') }]).added).toEqual([
      'n0.md',
    ]);
    const big = Buffer.alloc(51 * 1024 * 1024);
    expect(refusal(() => addSources(temp(), [{ path: 'big.csv', bytes: big }]))).toContain(
      'at most 50 MB',
    );
  });

  it('refuses links, given or inside a folder', () => {
    const dir = temp();
    write(join(dir, 'real', 'a.md'), 'a');
    try {
      symlinkSync(join(dir, 'real'), join(dir, 'linked'), 'junction');
    } catch {
      return; // this machine cannot make links
    }
    const root = temp();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(planSourcesAdd([join(dir, 'linked')], { root })).toBe(false);
    write(join(dir, 'outer', 'b.md'), 'b');
    symlinkSync(join(dir, 'real'), join(dir, 'outer', 'inner'), 'junction');
    expect(planSourcesAdd([join(dir, 'outer')], { root })).toBe(false);
    expect(existsSync(sources(root))).toBe(false);
    mkdirSync(join(root, 'plan'), { recursive: true });
    symlinkSync(dir, sources(root), 'junction');
    expect(refusal(() => addSources(root, [{ path: 'x.md', bytes: Buffer.from('x') }]))).toContain(
      'outside plan/sources/',
    );
  });

  it('names a missing path', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(planSourcesAdd(['nope'], { root: temp(), cwd: temp() })).toBe(false);
  });

  it('reads no Markdown from a zip that is not a Word document', () => {
    expect(docxMarkdown(makeZip([{ path: 'a.txt', data: 'a' }]), 1000)).toBeUndefined();
    const root = temp();
    const result = addSources(root, [{ path: 'odd.docx', bytes: Buffer.from('not a zip') }]);
    expect(result.added).toEqual(['odd.docx']);
  });
});

describe('round 2: one budget, linear Word reading, clashes and names', () => {
  const MB = 1024 * 1024;

  it('charges every zip of one addition against the same caps, before unpacking past them', () => {
    const root = temp();
    // Each zip fits alone (5 MB unpacked, a few KB packed); twelve together pass 50 MB.
    const zips = Array.from({ length: 12 }, (_, i) => ({
      path: `part${i}.zip`,
      bytes: makeZip([{ path: 'big.txt', data: Buffer.alloc(5 * MB) }]),
    }));
    expect(zips.every((zip) => zip.bytes.length < 100_000)).toBe(true);
    expect(refusal(() => addSources(root, zips))).toBe(
      'plan/sources/ holds at most 50 MB; this would make 55 MB. Nothing was added.',
    );
    const counted = Array.from({ length: 3 }, (_, i) => ({
      path: `set${i}.zip`,
      bytes: makeZip(Array.from({ length: 80 }, (_, j) => ({ path: `f${j}.txt`, data: 'x' }))),
    }));
    expect(refusal(() => addSources(root, counted))).toContain('at most 200 files');
    write(join(sources(root), 'old.csv'), Buffer.alloc(48 * MB));
    expect(refusal(() => addSources(root, zips.slice(0, 1)))).toContain('this would make 53 MB');
    expect(existsSync(join(sources(root), 'part0'))).toBe(false);
  });

  it('reads hostile Word XML in linear time: unclosed paragraphs, runs and entities', () => {
    for (const xml of [
      '<w:p>'.repeat(400_000),
      '<w:p><w:t>x</w:p>'.repeat(120_000),
      `<w:p><w:t>${'&aaaaaaa'.repeat(250_000)}`,
      `<w:p><w:pStyle w:val="${'a'.repeat(1_000)}`.repeat(2_000),
    ]) {
      const start = performance.now();
      documentMarkdown(xml);
      expect(performance.now() - start).toBeLessThan(1_000);
    }
    expect(documentMarkdown('<w:p><w:t>cut off')).toBe('cut off\n');
  });

  it('refuses a path that is both a file and a folder, on disk or in the addition, writing nothing', () => {
    const root = temp();
    write(join(sources(root), 'notes'), 'a file');
    expect(
      refusal(() =>
        addSources(root, [
          { path: 'first.md', bytes: Buffer.from('1') },
          { path: 'notes/a.md', bytes: Buffer.from('a') },
        ]),
      ),
    ).toBe(
      'notes would be both a file and a folder in plan/sources/. Rename one of them. Nothing was added.',
    );
    const zip = makeZip([
      { path: 'x', data: 'file' },
      { path: 'x/y.md', data: 'inside' },
    ]);
    expect(refusal(() => addSources(root, [{ path: 'z.zip', bytes: zip }]))).toContain(
      'z/x would be both',
    );
    write(join(sources(root), 'dir', 'inner.md'), 'x');
    expect(refusal(() => addSources(root, [{ path: 'dir', bytes: Buffer.from('x') }]))).toContain(
      'dir would be both',
    );
    expect(
      refusal(() =>
        addSources(root, [
          { path: 'A.md', bytes: Buffer.from('1') },
          { path: 'a.md', bytes: Buffer.from('2') },
        ]),
      ),
    ).toContain('a.md comes twice');
    expect(existsSync(join(sources(root), 'first.md'))).toBe(false);
  });

  it('refuses names Windows cannot keep, inside a zip too', () => {
    for (const path of ['a.md:hidden', 'CON', 'aux.txt', 'folder/LPT1.md', 'a.md.', 'b ', 'q?.md'])
      expect(() => sourcePath(path), path).toThrow(/a name some disks can’t keep/);
    expect(sourcePath('console.md').path).toBe('console.md');
    const zip = makeZip([{ path: 'nul.txt', data: 'x' }]);
    expect(refusal(() => addSources(temp(), [{ path: 'n.zip', bytes: zip }]))).toContain(
      'n/nul.txt',
    );
  });

  it('honours the product’s secrets allowlist and refuses key files whatever their case', () => {
    const root = temp();
    const key = s('AK', 'IA', 'Z'.repeat(16));
    writeFileSync(join(root, 'secrets-allow.txt'), `${key}\n`);
    expect(addSources(root, [{ path: 'doc.md', bytes: Buffer.from(key) }]).added).toEqual([
      'doc.md',
    ]);
    expect(
      refusal(() => addSources(root, [{ path: 'SERVER.PEM', bytes: Buffer.from('x') }])),
    ).toContain('secret by its name');
  });
});

describe('round 3: repeats, long and control-character names, Word time', () => {
  /** One deflated record that many central entries point at, all with the same name. */
  function repeatingZip(name: string, copies: number, data: Buffer): Buffer {
    const one = makeZip([{ path: name, data }]);
    const end = one.length - 22;
    const centralAt = one.readUInt32LE(end + 16);
    const central = one.subarray(centralAt, end);
    const directory = Buffer.concat(Array.from({ length: copies }, () => central));
    const tail = Buffer.alloc(22);
    tail.writeUInt32LE(0x06054b50, 0);
    tail.writeUInt16LE(copies, 8);
    tail.writeUInt16LE(copies, 10);
    tail.writeUInt32LE(directory.length, 12);
    tail.writeUInt32LE(centralAt, 16);
    return Buffer.concat([one.subarray(0, centralAt), directory, tail]);
  }

  it('refuses a name repeated in a zip before unpacking the repeats, and loose repeats', () => {
    const root = temp();
    const zip = repeatingZip('same.txt', 300, Buffer.alloc(1024 * 1024));
    expect(zip.length).toBeLessThan(40_000);
    const start = performance.now();
    expect(refusal(() => addSources(root, [{ path: 'r.zip', bytes: zip }]))).toBe(
      'r/same.txt comes twice in what you added. Keep one. Nothing was added.',
    );
    expect(performance.now() - start).toBeLessThan(1_000);
    expect(
      refusal(() =>
        addSources(root, [
          { path: 'x.md', bytes: Buffer.from('1') },
          { path: 'X.md', bytes: Buffer.from('2') },
        ]),
      ),
    ).toContain('X.md comes twice');
    expect(
      refusal(() =>
        addSources(root, [
          { path: 'a.docx', bytes: makeDocx() },
          { path: 'a.docx.md', bytes: Buffer.from('mine') },
        ]),
      ),
    ).toContain('a.docx.md comes twice');
    expect(existsSync(sources(root))).toBe(false);
  });

  it('counts a replacement against the caps too, so no more than the cap is ever held', () => {
    const root = temp();
    write(join(sources(root), 'big.csv'), Buffer.alloc(30 * 1024 * 1024));
    expect(
      refusal(() => addSources(root, [{ path: 'big.csv', bytes: Buffer.alloc(30 * 1024 * 1024) }])),
    ).toContain('this would make 60 MB');
  });

  it('refuses control characters, parts over 255 characters and paths over 500, writing nothing', () => {
    const root = temp();
    for (const bad of ['z/bad\u0001.md', `${'x'.repeat(256)}.md`])
      expect(
        refusal(() =>
          addSources(root, [
            { path: 'first.md', bytes: Buffer.from('1') },
            { path: bad, bytes: Buffer.from('2') },
          ]),
        ),
      ).toContain('a name some disks can’t keep');
    const long = Array.from({ length: 3 }, () => 'd'.repeat(200)).join('/');
    expect(
      refusal(() => addSources(root, [{ path: `${long}.md`, bytes: Buffer.from('x') }])),
    ).toContain('longer than 500 characters');
    const zip = makeZip([{ path: `${'e'.repeat(250)}/${'f'.repeat(250)}.md`, data: 'x' }]);
    expect(refusal(() => addSources(root, [{ path: 'z.zip', bytes: zip }]))).toContain(
      'longer than 500 characters',
    );
    expect(existsSync(sources(root))).toBe(false);
  });

  it('bounds the time hostile Word files take: past the shared allowance they keep no copy', () => {
    const hostile = () => makeZip([{ path: 'word/document.xml', data: '<w:p>'.repeat(400_000) }]); // 2 MB of XML
    const files = Array.from({ length: 60 }, (_, i) => ({ path: `d${i}.docx`, bytes: hostile() }));
    const start = performance.now();
    const result = addSources(temp(), files);
    expect(performance.now() - start).toBeLessThan(5_000);
    const copies = result.added.filter((path) => path.endsWith('.md')).length;
    expect(copies).toBeLessThanOrEqual(5);
    expect(result.kept).toContain('d59.docx');
    const tooBig = makeZip([{ path: 'word/document.xml', data: '<w:p>'.repeat(500_000) }]);
    expect(addSources(temp(), [{ path: 'big.docx', bytes: tooBig }]).kept).toEqual(['big.docx']);
  });
});

describe('round 4: the Word copy’s name, refreshing a folder, and the right reasons', () => {
  it('keeps a Word file without a copy when the copy’s name would be too long, writing all else', () => {
    const root = temp();
    const part = `${'w'.repeat(250)}.docx`; // 255 characters: the copy would be 258
    const result = addSources(root, [
      { path: 'first.md', bytes: Buffer.from('1') },
      { path: part, bytes: makeDocx() },
    ]);
    expect(result.added).toEqual(['first.md', part]);
    expect(result.kept).toEqual([part]);
    const path = `${'p'.repeat(200)}/${'q'.repeat(200)}/${'r'.repeat(93)}.docx`; // exactly 500
    expect(path).toHaveLength(500);
    const deep = addSources(temp(), [{ path, bytes: makeDocx() }]);
    expect(deep.added).toEqual([path]);
    expect(deep.kept).toEqual([path]);
  });

  it('lets the same folder be added again: replaced files add nothing to the file count', () => {
    const root = temp();
    const folder = Array.from({ length: 120 }, (_, i) => ({
      path: `notes/n${i}.md`,
      bytes: Buffer.from(`v1 ${i}`),
    }));
    expect(addSources(root, folder).added).toHaveLength(120);
    const edited = folder.map((file) => ({ ...file, bytes: Buffer.from('v2') }));
    expect(addSources(root, edited).added).toHaveLength(120);
    expect(readFileSync(join(sources(root), 'notes', 'n7.md'), 'utf8')).toBe('v2');
    const more = Array.from({ length: 81 }, (_, i) => ({
      path: `x${i}.md`,
      bytes: Buffer.from('x'),
    }));
    expect(refusal(() => addSources(root, more))).toContain('this would make 201');
  });

  it('drops "." parts, takes Windows folder entries in zips, and names the right reason', () => {
    const root = temp();
    expect(sourcePath('a/./b.md').path).toBe('a/b.md');
    const zip = makeZip([
      { path: './a.md', data: 'a' },
      { path: 'dir\\', data: '' },
      { path: 'dir\\b.md', data: 'b' },
    ]);
    expect(addSources(root, [{ path: 'k.zip', bytes: zip }]).added).toEqual([
      'k/a.md',
      'k/dir/b.md',
    ]);
    expect(() => sourcePath('n:s')).toThrow(/a name some disks can’t keep/);
    expect(() => sourcePath('C:/x.md')).toThrow(/outside plan\/sources/);
  });
});
