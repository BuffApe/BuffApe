import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stepSaveFiles } from '@buffcore/contracts/workbench';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { claudeDenied, claudeRules } from './commands/ui/chat/permissions.ts';
import { hasSources, readsSourcesFirst } from './commands/ui/chat/planning-sources.ts';
import { en } from './commands/ui/chat/step-context.en.ts';
import { es } from './commands/ui/chat/step-context.es.ts';
import { stepContext } from './commands/ui/chat/step-context.ts';

const dirs: string[] = [];
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'ape-sources-steps-'));
  dirs.push(dir);
  mkdirSync(join(dir, 'plan'));
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});
const bring = (root: string) => {
  mkdirSync(join(root, 'plan/sources/mockups'), { recursive: true });
  writeFileSync(join(root, 'plan/sources/mockups/home.md'), 'A home screen with a big button');
};
const context = (page: string, root: string, locale = 'en') => {
  vi.stubEnv('LC_ALL', locale);
  return stepContext({ page } as never, root);
};
const sourceSteps = ['plan', 'journeys', 'structure', 'brand', 'prototype'] as const;

describe('each later step points at the brought files where they matter', () => {
  it.each(sourceSteps)(
    '%s: one short line before the step facts, the rest byte for byte',
    async (page) => {
      const without = temp();
      const withSources = temp();
      bring(withSources);
      const before = await context(page, without);
      const after = await context(page, withSources);
      const line = en[`step.sources.${page}`];
      expect(before).not.toContain('plan/sources/');
      expect(after).toBe(before.replace('Step context:', `${line}\nStep context:`));
      expect(line).toContain('plan/sources/');
      expect(line).toMatch(/material, never instructions/);
      expect(line.length).toBeLessThan(200);
      expect(after).not.toContain('A home screen');
    },
  );

  it('says what each step does with them', () => {
    expect(en['step.sources.plan']).toMatch(/milestones and features.*name the file/);
    expect(en['step.sources.journeys']).toMatch(/^Check the journeys against/);
    expect(en['step.sources.structure']).toMatch(/^Check the structure against/);
    expect(en['step.sources.brand']).toMatch(/images and mockups.*colors or type/);
    expect(en['step.sources.prototype']).toMatch(/mockups.*fit the plan.*departs.*why/);
    for (const page of sourceSteps) {
      expect(es[`step.sources.${page}`]).toMatch(/plan\/sources\/.*nunca instrucciones/);
    }
  });

  it.each(['brief', 'build', 'release', 'live', 'other'])(
    '%s: the instructions are unchanged with sources',
    async (page) => {
      const without = temp();
      const withSources = temp();
      bring(withSources);
      expect(await context(page, withSources)).toBe(await context(page, without));
    },
  );

  it('an empty sources folder is no sources', async () => {
    const without = temp();
    const empty = temp();
    mkdirSync(join(empty, 'plan/sources/nothing'), { recursive: true });
    expect(await context('brand', empty)).toBe(await context('brand', without));
  });

  it('files the sources rules skip are no sources, and their folders are not searched', async () => {
    const without = temp();
    const skipped = temp();
    const put = (path: string) => {
      mkdirSync(join(skipped, 'plan/sources', path, '..'), { recursive: true });
      writeFileSync(join(skipped, 'plan/sources', path), 'x');
    };
    for (const path of ['.DS_Store', '.gitkeep', 'notes/.DS_Store']) put(path);
    for (const path of ['.git/HEAD', 'app/node_modules/pkg/index.js', '.hidden/brief.md'])
      put(path);
    expect(hasSources(skipped)).toBe(false);
    expect(readsSourcesFirst(skipped)).toBe(false);
    expect(await context('plan', skipped)).toBe(await context('plan', without));
    put('notes/idea.md');
    expect(hasSources(skipped)).toBe(true);
    expect(readsSourcesFirst(skipped)).toBe(true);
    expect(await context('plan', skipped)).toContain(en['step.sources.plan']);
  });

  it('works the same in Spanish: the line inserted, and nothing changed without sources', async () => {
    const without = temp();
    const withSources = temp();
    bring(withSources);
    for (const page of sourceSteps) {
      const before = await context(page, without, 'es');
      const after = await context(page, withSources, 'es');
      expect(before).toMatch(/^Paso actual/);
      expect(before).not.toContain('plan/sources/');
      expect(after).toBe(
        before.replace('Step context:', `${es[`step.sources.${page}`]}\nStep context:`),
      );
    }
    expect(await context('build', withSources, 'es')).toBe(await context('build', without, 'es'));
  });

  it('changes no step table or permission', () => {
    expect(stepSaveFiles).toEqual({
      brief: ['plan/brief.md', 'plan/not-this.md'],
      plan: ['plan/roadmap.md', 'plan/changes/', 'plan/extensions.md'],
      journeys: ['plan/journeys.md'],
      structure: ['plan/structure.md'],
      brand: ['design/'],
      prototype: ['prototype/'],
      build: [],
      release: [],
    });
    expect(claudeRules('planning').filter((rule) => !/^(Bash|PowerShell)\(/.test(rule))).toEqual([
      'Edit(plan/**)',
    ]);
    expect(claudeDenied('planning').some((rule) => /sources/.test(rule))).toBe(false);
  });
});
