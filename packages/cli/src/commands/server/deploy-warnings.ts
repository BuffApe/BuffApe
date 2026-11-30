import { z } from 'zod';

const warning = z.object({
  extension: z.string().regex(/^[a-z][a-z0-9]*$/),
  count: z.number().int().positive(),
});
export type DeployWarning = z.infer<typeof warning> | { kind: 'intake-unchecked' };
const message = z.object({ intakeOrphans: z.array(warning).nullable() });

/** Deploy output contains progress too; retain only validated names and counts, never raw lines. */
export function intakeWarnings(output?: unknown): DeployWarning[] {
  let warnings: DeployWarning[] = [{ kind: 'intake-unchecked' }];
  for (const line of (typeof output === 'string' ? output : '').split('\n')) {
    try {
      const value = JSON.parse(line);
      if (!value || typeof value !== 'object' || !('intakeOrphans' in value)) continue;
      const parsed = message.safeParse(value);
      warnings =
        parsed.success && parsed.data.intakeOrphans !== null
          ? parsed.data.intakeOrphans
          : [{ kind: 'intake-unchecked' }];
    } catch {
      // A progress line, not the intake command's JSON result.
    }
  }
  return warnings;
}
