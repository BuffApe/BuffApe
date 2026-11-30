import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const repository = fileURLToPath(new URL('../../../', import.meta.url));
const script = join(repository, 'packages/cli/scripts/docs-site.mjs');
const moduleUrl = pathToFileURL(script).href;
const opening = '# Fixture\r\n\r\n```sh\r\nnpm create @buffcore@latest my-app\r\n```\r\n\r\n';
let temporary: string;
let root: string;
let out: string;

function put(path: string, content: string | Buffer) {
  const target = join(root, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function run(args: string[], inputRoot = root) {
  return spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { main } from ${JSON.stringify(moduleUrl)}; main(JSON.parse(process.argv[1]), process.argv[2]);`,
      JSON.stringify(args),
      inputRoot,
    ],
    { cwd: repository, encoding: 'utf8' },
  );
}

const built = (path: string) => readFileSync(join(out, path), 'utf8');

beforeEach(() => {
  temporary = mkdtempSync(join(tmpdir(), 'ape-docs-site-'));
  root = join(temporary, 'source');
  out = join(temporary, 'site');
  put('README.md', '# Home <guide>\r\n\r\n[Guide](docs/guide.md?mode=all#read-me)\r\n');
  put('docs/guide.md', '# Guide\n\n## Read me\n\n[Home](../README.md) [Nested](nested/topic.md)\n');
  put('docs/nested/topic.md', '# Topic\n\n[Guide][g]\n\n[g]: ../guide.md#read-me\n');
  put('llms.txt', `${opening}## Working on a product\n\nOld hand-written index.\n`);
});

afterEach(() => {
  // This tree holds only fixture text and build output, never pnpm links.
  rmSync(temporary, { recursive: true, force: true });
});

describe('docs site', () => {
  it('renders each page with relative links, heading anchors and byte-equal Markdown twins', () => {
    expect(run([out]).status).toBe(0);
    expect(built('index.html')).toContain('<title>Home &#60;guide&#62;</title>');
    expect(built('index.html')).toContain('href="docs/guide.html?mode=all#read-me"');
    expect(built('docs/guide.html')).toContain('href="../index.html"');
    expect(built('docs/guide.html')).toContain('href="nested/topic.html"');
    expect(built('docs/guide.html')).toContain('<h2 id="read-me">Read me</h2>');
    expect(built('docs/nested/topic.html')).toContain('href="../guide.html#read-me"');
    for (const [source, twin] of [
      ['README.md', 'index.md'],
      ['docs/guide.md', 'docs/guide.md'],
      ['docs/nested/topic.md', 'docs/nested/topic.md'],
    ] as const) {
      expect(readFileSync(join(out, twin))).toEqual(readFileSync(join(root, source)));
    }
  });

  it('shows raw HTML in a doc as text, never as markup', () => {
    put(
      'docs/raw.md',
      '# Raw\n\n<script>alert(1)</script>\n\nText <img src=x onerror=alert(1)> here.\n',
    );
    expect(run([out]).status).toBe(0);
    const page = built('docs/raw.html');
    expect(page).not.toContain('<script>');
    expect(page).not.toContain('<img');
    expect(page).toContain('&#60;script&#62;alert(1)&#60;/script&#62;');
  });

  it('excludes working folders, known internal documents and explicit internal markers', () => {
    const excluded = [
      'direction/draft.md',
      'plans/work.md',
      'INBOX.md',
      'PROGRESS.md',
      'FOUNDATION_PLAN.md',
      'secret.internal.md',
      'nested/marked.md',
    ];
    for (const path of excluded) put(`docs/${path}`, '<!-- internal -->\n# Private\n');
    // Folder and filename exclusions work independently of the marker.
    put('docs/plans/work.md', '# Working plan\n[Missing](missing.md)\n');
    put('docs/INBOX.md', '# Inbox\n');
    put('docs/secret.internal.md', '# Internal\n');
    put('docs/guide.md', '# Guide\n[Plan](plans/work.md) [Inbox](INBOX.md)\n');
    expect(run([out]).status).toBe(0);
    expect(built('docs/guide.html')).toContain('Plan Inbox');
    expect(built('docs/guide.html')).not.toContain('<a');
    for (const path of excluded) {
      expect(existsSync(join(out, 'docs', path))).toBe(false);
      expect(existsSync(join(out, 'docs', path.replace(/\.md$/, '.html')))).toBe(false);
      expect(built('llms.txt')).not.toContain(path);
    }
    expect(built('llms-full.txt')).not.toContain('# Private');
  });

  it('keeps the exact opening and generates both indexes in deterministic page order', () => {
    expect(run([out]).status).toBe(0);
    const index = `${opening}## Pages\n\n- [Home <guide>](index.md)\n- [Guide](docs/guide.md)\n- [Topic](docs/nested/topic.md)\n`;
    expect(built('llms.txt')).toBe(index);
    expect(built('llms-full.txt')).toBe(
      [
        `# index.md\n\n${readFileSync(join(root, 'README.md'), 'utf8')}\n`,
        `# docs/guide.md\n\n${readFileSync(join(root, 'docs/guide.md'), 'utf8')}\n`,
        `# docs/nested/topic.md\n\n${readFileSync(join(root, 'docs/nested/topic.md'), 'utf8')}\n`,
      ].join('\n'),
    );
    expect(run(['--refresh-llms']).status).toBe(0);
    expect(readFileSync(join(root, 'llms.txt'), 'utf8')).toBe(index);
    expect(run(['--refresh-llms']).status).toBe(0);
    expect(readFileSync(join(root, 'llms.txt'), 'utf8')).toBe(index);
  });

  it('resolves root-relative and encoded links, preserving external URLs and fragments', () => {
    put('docs/space name.md', '# Space\n');
    put(
      'docs/guide.md',
      '# Guide\n[Root](/README.md) [Space](space%20name.md#space)\n' +
        '[Web](https://example.test/guide.md) [Here](#guide) [Index](../llms.txt)\n' +
        '[Full](/llms-full.txt) [File](../package.json)\n',
    );
    put('package.json', '{}\n');
    expect(run([out]).status).toBe(0);
    const html = built('docs/guide.html');
    for (const href of [
      '../index.html',
      'space%20name.html#space',
      'https://example.test/guide.md',
      '#guide',
      '../llms.txt',
      '../llms-full.txt',
    ])
      expect(html).toContain(`href="${href}"`);
    expect(html).not.toContain('href="../package.json"');
  });

  it('fails with the source and missing link, without writing a partial site', () => {
    put('docs/guide.md', '# Guide\n[Broken](nested/missing.md#start)\n');
    const result = run([out]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('docs/guide.md: missing local link nested/missing.md#start');
    expect(existsSync(out)).toBe(false);
  });

  it('refuses paths inside the source and occupied output directories', () => {
    const inside = run([join(root, 'output')]);
    expect(inside.status).toBe(1);
    expect(inside.stderr).toContain('Output must be outside the repository');
    mkdirSync(out);
    writeFileSync(join(out, 'keep.md'), 'Keep this file');
    expect(run([out]).stderr).toContain('Output must be an empty directory');
    expect(built('keep.md')).toBe('Keep this file');
  });

  it('reports CLI usage when output is missing', () => {
    const result = spawnSync(process.execPath, [script], { cwd: repository, encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'docs-site: Usage: node packages/cli/scripts/docs-site.mjs <out>',
    );
  });

  it('keeps committed root llms.txt in sync with the source', () => {
    const result = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { generatedLlms } from ${JSON.stringify(moduleUrl)}; process.stdout.write(generatedLlms());`,
      ],
      { cwd: repository, encoding: 'utf8' },
    );
    expect(result.status, result.stderr).toBe(0);
    expect(
      readFileSync(join(repository, 'llms.txt'), 'utf8'),
      'Refresh with: node packages/cli/scripts/docs-site.mjs --refresh-llms',
    ).toBe(result.stdout);
  });
});
