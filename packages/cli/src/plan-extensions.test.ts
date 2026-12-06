import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PLAN_EXTENSION_KINDS, planFactsSchema } from '@buffcore/contracts/workbench';
import { afterEach, describe, expect, it } from 'vitest';
import { changeResult } from './commands/change.ts';
import {
  type PlanExtension,
  parsePlanExtensions,
  planExtensionLine,
  planExtensionProblems,
  readPlanExtensions,
} from './commands/ui/plan-extensions.ts';

const dirs: string[] = [];
afterEach(() => {
  delete process.env.LANG;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function product(extensions: string) {
  const root = mkdtempSync(join(tmpdir(), 'ape-plan-ext-'));
  dirs.push(root);
  mkdirSync(join(root, 'plan', 'changes'), { recursive: true });
  writeFileSync(join(root, 'buffcore.config.ts'), 'export default {};\n');
  writeFileSync(join(root, 'plan', 'extensions.md'), extensions);
  return root;
}

const every: PlanExtension[] = [
  { kind: 'use', name: 'uploads', why: 'photos on each job' },
  { kind: 'improve', name: '@buffcore/feedback', why: 'a screenshot with each note' },
  { kind: 'build to share', name: 'sms', why: 'texting customers', extra: 'about half a day' },
  { kind: 'request', name: 'calendar', why: 'most products book time' },
  { kind: 'product only', name: 'quotes' },
];
const file = (lines: string) =>
  `# Extensions\n\nWhat the plan does for each capability.\n\n${lines}\n`;

describe('plan/extensions.md', () => {
  it('round-trips each kind through the file', () => {
    expect(PLAN_EXTENSION_KINDS).toHaveLength(5);
    const text = file(every.map(planExtensionLine).join('\n'));
    const read = parsePlanExtensions(text);
    expect(read).toEqual({ extensions: every, problems: [] });
    expect(planFactsSchema.shape.extensions.parse(read.extensions)).toEqual(every);
  });

  it('keeps every kind through an edit elsewhere in the file', () => {
    const text = file(every.map(planExtensionLine).join('\n'));
    const edited = text
      .replace('What the plan does', '<!-- a note -->\nWhat the person changed: the plan does')
      .replace('only: quotes', 'only: quotes - only this shop prices jobs this way')
      .replace('# Extensions', '# Extensions\n\n## Picked on Monday');
    const { extensions, problems } = parsePlanExtensions(edited);
    expect(problems).toEqual([]);
    expect(extensions.map((e) => e.kind)).toEqual(every.map((e) => e.kind));
    expect(extensions.at(-1)).toEqual({
      kind: 'product only',
      name: 'quotes',
      why: 'only this shop prices jobs this way',
    });
    expect(extensions[2]?.extra).toBe('about half a day');
  });

  it('refuses an unknown kind by its line, in English and Spanish, and reads the rest', async () => {
    const root = product(file('- use: uploads\n- requst: sms - texting\n- use: two words here'));
    const { extensions, problems } = parsePlanExtensions(file('- use: uploads\n- requst: sms'));
    expect(extensions).toEqual([{ kind: 'use', name: 'uploads' }]);
    expect(problems).toEqual([
      { line: 6, message: expect.stringContaining('"requst" is not a kind') },
    ]);
    const found = await planExtensionProblems(root);
    expect(found.map((p) => [p.file, p.field])).toEqual([
      ['plan/extensions.md', '6'],
      ['plan/extensions.md', '7'],
    ]);
    expect(found[1]?.message).toContain('not in the form');
    process.env.LANG = 'es_ES.UTF-8';
    expect((await planExtensionProblems(root))[0]?.message).toContain('"requst" no es un tipo');
  });

  it('leaves other bullets and nested sub-points alone as prose', () => {
    const text = file(
      [
        '- Note: ask Sam about texting',
        '- note: ask Sam',
        '- todo: check the price',
        '- ask: the owner',
        '- use: uploads - photos',
        '  - requst: a nested thought',
        '- remember the quotes page',
      ].join('\n'),
    );
    expect(parsePlanExtensions(text)).toEqual({
      extensions: [{ kind: 'use', name: 'uploads', why: 'photos' }],
      problems: [],
    });
    // A typo of a kind is still checked: one edit from `use`, two from a longer kind.
    for (const head of ['uses', 'requst', 'build to shre', 'product onyl'])
      expect(parsePlanExtensions(`- ${head}: x`).problems, head).toHaveLength(1);
    const long = parsePlanExtensions(file(`- use: ${'x'.repeat(5000)}`));
    expect(long.extensions[0]?.name).toHaveLength(4000);
  });

  it('is a problem `ape change` reports, and the studio reads the known lines', async () => {
    const root = product(file('- build to share: sms (extra: a day)\n- reqest: calendar'));
    const result = await changeResult(undefined, {}, async () => ({}) as never, root);
    expect(result.ok).toBe(false);
    expect(result.problems).toEqual([
      expect.objectContaining({ file: 'plan/extensions.md', field: '6' }),
    ]);
    expect(await readPlanExtensions(root)).toEqual([
      { kind: 'build to share', name: 'sms', extra: 'a day' },
    ]);
  });
});
