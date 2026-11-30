import type { ContentCheckResults } from '@buffcore/contracts/content';
import type { App } from '@buffcore/server';
import { contentKind } from './kinds.ts';

/**
 * Run an item kind's code checks (`contentKinds[kind].checks`) on content its schema has read.
 * Every check runs; each answers with a reason it fails, or nothing. The results, by code, are
 * stored on the draft at every save. A failing check never refuses a save: set review shows it,
 * and the person approving the set decides.
 */
export function runChecks(
  app: App,
  item: { kind: string; key: string; locale: string },
  content: Record<string, unknown>,
): ContentCheckResults {
  const { kind, key, locale } = item;
  const checks = contentKind(app, kind)?.checks ?? {};
  return Object.fromEntries(
    Object.entries(checks).map(([code, check]) => [
      code,
      check(content, { kind, key, locale }) ?? null,
    ]),
  );
}
