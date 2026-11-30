import { expect, it } from 'vitest';
import { markBuiltBodySchema, stepOwnsFile, stepSaveFiles } from './workbench.ts';

it('binds the mark-built save to one recorded version and refuses file or agent inputs', () => {
  const request = { step: 'mark-built', change: 'C-001', version: 2, commit: 'a'.repeat(40) };
  expect(markBuiltBodySchema.parse(request)).toEqual(request);
  for (const fields of [{ commit: 'main' }, { version: 0 }, { files: [] }, { agent: 'codex' }])
    expect(markBuiltBodySchema.safeParse({ ...request, ...fields }).success).toBe(false);
});

it('Structure owns only its plan file and preserves the other step defaults', () => {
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
  expect(stepOwnsFile('brief', 'plan/not-this.md')).toBe(true);
  expect(stepOwnsFile('structure', 'plan/structure.md')).toBe(true);
  expect(stepOwnsFile('structure', 'plan/journeys.md')).toBe(false);
  expect(stepOwnsFile('journeys', 'plan/structure.md')).toBe(false);
});

it('shares case-insensitive step ownership without broadening file or directory boundaries', () => {
  for (const [step, paths] of Object.entries(stepSaveFiles)) {
    for (const path of paths) {
      const file = path.endsWith('/') ? `${path}own.md` : path;
      expect(stepOwnsFile(step, file.toUpperCase())).toBe(true);
      expect(stepOwnsFile(step, `other/${file}`)).toBe(false);
      expect(
        stepOwnsFile(
          step,
          path.endsWith('/') ? `${path.slice(0, -1)}-other/own.md` : `${file}.bak`,
        ),
      ).toBe(false);
    }
  }
  for (const step of ['build', 'release', 'unknown'])
    expect(stepOwnsFile(step, 'plan/brief.md')).toBe(false);
  expect(stepOwnsFile('brief', 'plan/roadmap.md')).toBe(false);
  expect(stepOwnsFile('plan', 'plan/brief.md')).toBe(false);
});
