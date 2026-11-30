import { z } from 'zod';
import { redactOutput } from './redacted-stream.ts';

// A successful comparison is the producer's evolving JSON document. Preserve its fields and
// order after the same hidden-value redaction as main; failure diagnostics use the other door.
export const comparisonSchema = z
  .record(z.string(), z.unknown())
  .refine((value) => value.ok !== false && !value.error);
export type Comparison = z.infer<typeof comparisonSchema>;

/** The ordinary command redactor protects values without normalizing business data as findings. */
export function captureComparison(
  value: unknown,
  hidden: readonly string[],
): Comparison | undefined {
  const result = comparisonSchema.safeParse(value);
  if (!result.success) return;
  return JSON.parse(
    JSON.stringify(result.data, (_key, entry: unknown) =>
      typeof entry === 'string' ? redactOutput(entry, hidden).text : entry,
    ),
  ) as Comparison;
}
