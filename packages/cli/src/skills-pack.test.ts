import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isMap, parseDocument } from 'yaml';
import { scan } from './commands/check-public.ts';

const pack = join(dirname(fileURLToPath(import.meta.url)), '../../../skills-pack');
const skills = join(pack, 'skills');
const names = [
  'build-a-slice',
  'plan-a-change',
  'prototype-first',
  'ship-safely',
  'verify-before-done',
];

/** Parse YAML rather than accepting a header that merely looks like front matter. */
function frontMatterProblems(folder: string, text: string): string[] {
  const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)?.[1];
  if (header === undefined) return ['missing front matter'];
  const doc = parseDocument(header);
  if (doc.errors.length || !isMap(doc.contents)) return ['invalid front matter'];
  const name = doc.get('name');
  const description = doc.get('description');
  const problems: string[] = [];
  if (typeof name !== 'string' || name.length > 64 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name))
    problems.push('invalid name');
  if (name !== folder) problems.push('name differs from folder');
  if (typeof description !== 'string' || !description.trim() || description.length > 1024)
    problems.push('invalid description');
  return problems;
}

const BUFFCORE_COMMAND = /\bape\b|\bpnpm\s+verify\b/i;

/** The only exception is one final paragraph, not everything after a matching heading. */
function commandProblems(text: string): string[] {
  const footer = /\n## With BuffCore\r?\n\r?\n([^\r\n]+(?:\r?\n[^\r\n]+)*)\s*$/.exec(text);
  if (!footer || /^\s*(?:#|[-*] |\d+\. |```)/m.test(footer[1] ?? ''))
    return ['missing final With BuffCore paragraph'];
  const problems: string[] = [];
  if (BUFFCORE_COMMAND.test(text.slice(0, footer.index)))
    problems.push('BuffCore command outside With BuffCore');
  if (!BUFFCORE_COMMAND.test(footer[1] ?? '')) problems.push('With BuffCore names no command');
  if ((text.match(/^## With BuffCore\r?$/gm) ?? []).length !== 1)
    problems.push('more than one With BuffCore heading');
  return problems;
}

function* packFiles(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* packFiles(path);
    else yield path;
  }
}

const valid = (header = 'name: sample\ndescription: Use when planning a change.') =>
  `---\n${header}\n---\n\n# Sample\n\nUse the project's tools.\n` +
  '\n## With BuffCore\n\nRun `ape change <id> --check`.\n';

describe('the standalone skills pack', () => {
  it('contains exactly the five skills and an installation guide', () => {
    expect(readdirSync(skills).sort()).toEqual(names);
    expect(readFileSync(join(pack, 'README.md'), 'utf8')).toContain(
      'npx skills add <the BuffCore repository>/skills-pack',
    );
  });

  it.each(names)('%s is installable, short and useful without BuffCore commands', (name) => {
    const text = readFileSync(join(skills, name, 'SKILL.md'), 'utf8');
    expect(frontMatterProblems(name, text)).toEqual([]);
    expect(commandProblems(text)).toEqual([]);
    expect(text.trimEnd().split(/\r?\n/).length).toBeLessThanOrEqual(120);
  });

  it('scans every pack file, including the README and nested supporting files', () => {
    const problems = [...packFiles(pack)].flatMap((path) =>
      scan(relative(pack, path), readFileSync(path, 'utf8')),
    );
    expect(problems).toEqual([]);
  });
});

describe('the pack guards', () => {
  it('accepts valid YAML, including quoted and folded descriptions and CRLF', () => {
    expect(frontMatterProblems('sample', valid())).toEqual([]);
    expect(
      frontMatterProblems('sample', valid('name: sample\ndescription: "Use: planning."')),
    ).toEqual([]);
    expect(
      frontMatterProblems(
        'sample',
        valid('name: sample\ndescription: >\n  Use when\n  planning.').replaceAll('\n', '\r\n'),
      ),
    ).toEqual([]);
  });

  it.each([
    ['no header', '# Sample', 'missing front matter'],
    ['unclosed header', '---\nname: sample', 'missing front matter'],
    ['bad YAML', valid('name: [sample'), 'invalid front matter'],
    ['duplicate keys', valid('name: sample\nname: other'), 'invalid front matter'],
    ['list header', valid('- sample'), 'invalid front matter'],
    ['missing name', valid('description: Plan a change.'), 'invalid name'],
    ['bad name', valid('name: Bad_Name\ndescription: Plan.'), 'invalid name'],
    ['long name', valid(`name: ${'a'.repeat(65)}\ndescription: Plan.`), 'invalid name'],
    ['wrong folder', valid('name: other\ndescription: Plan.'), 'name differs from folder'],
    ['missing description', valid('name: sample'), 'invalid description'],
    ['blank description', valid('name: sample\ndescription: " "'), 'invalid description'],
    ['non-string description', valid('name: sample\ndescription: [Plan]'), 'invalid description'],
    [
      'long description',
      valid(`name: sample\ndescription: ${'a'.repeat(1025)}`),
      'invalid description',
    ],
  ])('rejects %s', (_label, text, problem) => {
    expect(frontMatterProblems('sample', text)).toContain(problem);
  });

  it.each(['ape', 'ape deploy', 'pnpm ape design check', 'ape-critique', 'pnpm verify'])(
    'refuses %s outside the closing paragraph, even without backticks',
    (command) => {
      const text = valid().replace("Use the project's tools.", `Run ${command}.`);
      expect(commandProblems(text)).toContain('BuffCore command outside With BuffCore');
    },
  );

  it('accepts a closing command paragraph in either newline style', () => {
    expect(commandProblems(valid())).toEqual([]);
    expect(commandProblems(valid().replaceAll('\n', '\r\n'))).toEqual([]);
  });

  it('does not exempt later paragraphs, headings or duplicate footers', () => {
    expect(commandProblems(`${valid()}\nRun ape deploy.\n`)).toContain(
      'missing final With BuffCore paragraph',
    );
    expect(commandProblems(`${valid()}\n## More\nRun ape deploy.\n`)).toContain(
      'missing final With BuffCore paragraph',
    );
    expect(commandProblems(`${valid()}\n## With BuffCore\n\nRun ape deploy.\n`)).toContain(
      'more than one With BuffCore heading',
    );
    expect(commandProblems('# Sample\n')).toContain('missing final With BuffCore paragraph');
    expect(
      commandProblems(valid().replace('ape change <id> --check', 'the usual checks')),
    ).toContain('With BuffCore names no command');
  });

  it.each([
    [10, 1, 2, 3],
    [172, 16, 0, 1],
    [172, 31, 255, 254],
    [192, 168, 1, 2],
  ])('catches private example %s.%s.%s.%s with the public-tree scanner', (...octets) => {
    expect(scan('skills/sample/references/example.md', `Host: ${octets.join('.')}`)).toEqual([
      expect.stringContaining('private IPv4 address'),
    ]);
  });

  it('allows the documentation address ranges', () => {
    expect(scan('README.md', '192.0.2.1 198.51.100.1 203.0.113.1 2001:db8::1')).toEqual([]);
  });
});
