import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { parseStructure, readStructure } from './commands/ui/plan-structure.ts';

const header =
  '# App structure\n| Section | First screen | Who | Place | Main |\n|---|---|---|---|---|\n';
const notes = '\nDetail: inside Home; Back to Home.\nPhone: tabs; wider: rail.';
const home = '| Home | / | members | app | yes |';
const billing = '| Billing | /billing (planned, C-020) | members | app | no |';
const text = `${header}${home}\n${billing}${notes}`;
const folders: string[] = [];
beforeEach(() => vi.stubEnv('LC_ALL', 'en'));
afterEach(() => {
  vi.unstubAllEnvs();
  for (const folder of folders.splice(0)) {
    if (!folder.startsWith(join(tmpdir(), 'buffcore-planned-')))
      throw new Error('Unexpected fixture path');
    rmSync(folder, { recursive: true, force: true });
  }
});

it('keeps a planned row planned while its change lists the screen, then makes it ordinary', () => {
  const changes = new Map([['C-020', ['/billing', 'Invoices']]]);
  expect(parseStructure(text, ['/'], changes).rows[1]).toEqual({
    section: 'Billing',
    screen: '/billing',
    who: 'members',
    place: 'app',
    main: false,
    planned: 'C-020',
  });
  // Once the route exists the row is ordinary, whatever the change says.
  expect(parseStructure(text, ['/', '/billing'], new Map()).rows[1]).toEqual({
    section: 'Billing',
    screen: '/billing',
    who: 'members',
    place: 'app',
    main: false,
  });
});

it.each(['en', 'es'])('refuses a planned row its change does not list (%s)', (locale) => {
  vi.stubEnv('LC_ALL', locale);
  for (const changes of [new Map(), new Map([['C-020', ['/invoices']]])])
    expect(() => parseStructure(text, ['/'], changes)).toThrow(
      locale === 'es'
        ? /\/billing está planificada en C-020, pero ese cambio no la incluye/
        : /\/billing is planned in C-020, but that change does not list it/,
    );
  // An unplanned row naming a missing route is still not found.
  expect(() => parseStructure(text.replace(' (planned, C-020)', ''), ['/'], new Map())).toThrow(
    locale === 'es' ? 'no se encontró' : 'was not found',
  );
});

it('reads the change files beside the structure', async () => {
  const root = mkdtempSync(join(tmpdir(), 'buffcore-planned-'));
  folders.push(root);
  mkdirSync(join(root, 'plan/changes'), { recursive: true });
  mkdirSync(join(root, 'apps/app/src/app'), { recursive: true });
  writeFileSync(join(root, 'apps/app/src/app/index.tsx'), 'export default function Home() {}');
  writeFileSync(join(root, 'plan/structure.md'), text);
  writeFileSync(
    join(root, 'plan/changes/C-020-billing.md'),
    [
      '---',
      'id: C-020',
      'title: Billing',
      'milestone: Members pay',
      'type: feature',
      'dependsOn: []',
      'touches:',
      '  modules: []',
      "  screens: ['/billing']",
      '  tables: []',
      '  services: []',
      'doneWhen: [pnpm verify]',
      '---',
      '',
    ].join('\n'),
  );
  expect((await readStructure(root))?.rows[1]?.planned).toBe('C-020');
  writeFileSync(join(root, 'apps/app/src/app/billing.tsx'), 'export default function Billing() {}');
  expect((await readStructure(root))?.rows[1]?.planned).toBeUndefined();
});
