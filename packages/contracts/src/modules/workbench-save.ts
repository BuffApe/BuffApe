import { z } from 'zod';

export const markBuiltBodySchema = z.strictObject({
  step: z.literal('mark-built'),
  change: z.string().regex(/^C-\d{3,}$/),
  version: z.number().int().positive(),
  commit: z.string().regex(/^[a-f0-9]{40}$/),
});
export type MarkBuiltBody = z.infer<typeof markBuiltBodySchema>;

/** One artifact list for the studio's save defaults and per-step cleanliness. */
export const stepSaveFiles = {
  brief: ['plan/brief.md', 'plan/not-this.md'],
  plan: ['plan/roadmap.md', 'plan/changes/', 'plan/extensions.md'],
  journeys: ['plan/journeys.md'],
  structure: ['plan/structure.md'],
  brand: ['design/'],
  prototype: ['prototype/'],
  build: [],
  release: [],
} as const;

export function stepOwnsFile(step: string, file: string): boolean {
  const normalized = file.toLowerCase();
  return (
    Object.hasOwn(stepSaveFiles, step) &&
    stepSaveFiles[step as keyof typeof stepSaveFiles].some((path) =>
      path.endsWith('/') ? normalized.startsWith(path) : normalized === path,
    )
  );
}
