import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { createTranslator, nextSteps } from './commands/create-steps.ts';

const snippet = '{"permissions":{"additionalDirectories":["../<folder>"]}}';
const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

afterEach(() => vi.restoreAllMocks());

it.each(['en', 'es'])('prints the one-folder setup before the first plan in %s', (locale) => {
  const options = new Intl.NumberFormat().resolvedOptions();
  vi.spyOn(Intl.NumberFormat.prototype, 'resolvedOptions').mockReturnValue({ ...options, locale });
  const output = nextSteps('sample', false);
  expect(output).toContain(snippet);
  expect(output).toContain('.claude/settings.local.json');
  expect(output).toContain(locale === 'en' ? 'git-ignored' : 'ignorado por git');
  expect(output).toContain(
    createTranslator.t(locale, 'create.referenceFolder', { snippet, folder: '../<folder>' }),
  );
  expect(output).toContain(locale === 'en' ? 'read and change files' : 'leer y cambiar archivos');
});

it.each(['../templates/product/README.md', '../../../.claude/skills/ape-plan-change/SKILL.md'])(
  'keeps the setup words in the shipped source %s',
  (path) => {
    const text = source(path);
    expect(text).toContain(snippet);
    expect(text).toContain('.claude/settings.local.json');
    expect(text).toContain('git-ignored');
    expect(text).toContain('read and change files');
  },
);
