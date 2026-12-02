import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { firstSurface } from './commands/prototype/comp.ts';
import { parseStructure } from './commands/ui/plan-structure.ts';
import { withSurface } from './commands/ui/structure-surface.ts';

const table =
  '| Section | First screen | Who | Place | Main |\n|---|---|---|---|---|\n| Home | / | members | app | yes |\n';
const notes = '\nPhone: tabs; wider: rail.\n';
const file = (head: string) => `${head}${table}${notes}`;
const folders: string[] = [];
beforeEach(() => vi.stubEnv('LC_ALL', 'en'));
afterEach(() => {
  vi.unstubAllEnvs();
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

it('reads which surface comes first from the header, desktop when the file names none', () => {
  expect(parseStructure(file('# App structure\n\n')).surface).toBe('desktop');
  expect(parseStructure(file('# App structure\n\nSurface: phone\n\n')).surface).toBe('phone');
  expect(parseStructure(file('Surface: desktop\n')).surface).toBe('desktop');
});

it('reads the surface only before the table; refuses a second one or an unknown surface', () => {
  // After the table the line is a note like any other: the header is the only place it counts.
  expect(parseStructure(`${table}${notes}Surface: phone\n`).surface).toBe('desktop');
  expect(() => parseStructure(file('Surface: phone\nSurface: desktop\n'))).toThrow();
  expect(() => parseStructure(file('Surface: tablet\n'))).toThrow();
});

it('writes the answer after the title, or replaces the line already there', () => {
  const written = withSurface(file('# App structure\n\n'), 'phone');
  expect(written.startsWith('# App structure\n\nSurface: phone\n\n|')).toBe(true);
  expect(parseStructure(written).surface).toBe('phone');
  expect(parseStructure(withSurface(written, 'desktop')).surface).toBe('desktop');
  expect(withSurface(written, 'desktop').match(/Surface:/g)).toHaveLength(1);
  const crlf = withSurface(file('').replaceAll('\n', '\r\n'), 'phone');
  expect(crlf.startsWith('Surface: phone\r\n\r\n|')).toBe(true);
});

it('the snapshot reads the same surface from the file, desktop without one', () => {
  const root = mkdtempSync(join(tmpdir(), 'buffcore-surface-'));
  folders.push(root);
  expect(firstSurface(root)).toBe('desktop');
  mkdirSync(join(root, 'plan'));
  writeFileSync(join(root, 'plan', 'structure.md'), file('# App\n\nSurface: phone\n\n'));
  expect(firstSurface(root)).toBe('phone');
  writeFileSync(join(root, 'plan', 'structure.md'), `${table}${notes}Surface: phone\n`);
  expect(firstSurface(root)).toBe('desktop');
  expect(readFileSync(join(root, 'plan', 'structure.md'), 'utf8')).toContain('Surface: phone');
});

it('keeps a byte-order mark first when it writes the surface', () => {
  const written = withSurface(`﻿${file('')}`, 'phone');
  expect(written.startsWith('﻿Surface: phone\n\n|')).toBe(true);
  expect(parseStructure(written).surface).toBe('phone');
});

it('reads the surface in any case with spaces around it, and names a wrong Surface line', () => {
  expect(parseStructure(file('Surface: Phone  \n')).surface).toBe('phone');
  expect(parseStructure(file('SURFACE:desktop\n')).surface).toBe('desktop');
  expect(() => parseStructure(file('Surface: tablet\n'))).toThrow(
    /Surface: desktop or Surface: phone/,
  );
  expect(() => parseStructure(file('surface: phone\nSurface: desktop\n'))).toThrow(
    'Row 2 ("Surface: desktop")',
  );
  expect(withSurface(file('surface: Phone \n'), 'desktop').match(/urface/g)).toHaveLength(1);
  const root = mkdtempSync(join(tmpdir(), 'buffcore-surface-'));
  folders.push(root);
  mkdirSync(join(root, 'plan'));
  writeFileSync(join(root, 'plan', 'structure.md'), `﻿Surface: PHONE \n\n${table}${notes}`);
  expect(firstSurface(root)).toBe('phone');
});
