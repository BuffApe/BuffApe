import type { WeekNumbers } from '@buffcore/contracts/automation';
import { defineEntity, p } from '@buffcore/db';

/**
 * A week's summary (`summary.ts`), by its first day (`YYYY-MM-DD`, UTC): the numbers gathered when
 * it was written, and the page AI wrote from them in each Owner language (none with AI off). The
 * Overview reads the latest. Counts and the business's own words only: never a person.
 */
export const AutomationSummary = defineEntity({
  name: 'AutomationSummary',
  tableName: 'automation_summaries',
  properties: {
    weekFrom: p.text().primary(),
    weekTo: p.text(),
    numbers: p.json<WeekNumbers>(),
    /** Paragraphs by language. */
    pages: p.json<Record<string, string[]>>(),
    writtenAt: p.datetime(),
  },
});
