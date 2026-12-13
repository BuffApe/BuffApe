/**
 * The limits' words: the sentence the agent reads for a crossed limit, in the turn's language,
 * and the limit a refused call's result names. Plain Node only: the hook runs it.
 */
import { en } from './limits.en.ts';
import { es } from './limits.es.ts';
import type { Limit, RefusedKind } from './limits.ts';

const catalogs = { en, es } as const;
/** The limits a refused call's card names; `consent` has no card of its own yet (a plain refusal). */
type NamedLimit = Exclude<RefusedKind, 'consent'>;
const REFUSED: NamedLimit[] = [
  'secrets',
  'deploy',
  'push',
  'settings',
  'publish',
  'release',
  'approval',
  'commit',
];

/**
 * The limit a refused call's result names: the hook's own sentence for it, in either language,
 * came back as the result. Nothing when it names none.
 */
export function refusalLimit(text: string): NamedLimit | undefined {
  return REFUSED.find((kind) =>
    Object.values(catalogs).some((words) =>
      text.includes(words[`limits.${kind}`].replace('`{part}`', '')),
    ),
  );
}
/**
 * Refusals that name no limit the card knows: Never ask's own (never-ask.ts, turn-guard.ts), and
 * the consent commands (`consent`).
 */
const NEVER = [
  'limits.consent',
  'limits.never.unread',
  'limits.never.mention',
  'limits.never.pattern',
  'limits.never.download',
  'limits.never.asked',
  'limits.never.unplaced',
] as const;

/**
 * A call Never ask refused without naming a limit (a script the studio can't read, a mention of
 * something it couldn't place): its sentence, in either language, came back as the result, so the
 * chat shows the call refused, never run. Each fixed part of the sentence must be there.
 */
export function neverRefused(text: string): boolean {
  return NEVER.some((key) =>
    Object.values(catalogs).some((words) =>
      words[key]
        .split(/\{\w+\}/)
        .map((part) => part.replace(/^`|`$/g, '').trim())
        .filter((part) => part.length > 12)
        .every((part) => text.includes(part)),
    ),
  );
}

/** The agent's words in the turn's language (LANG), with `{name}` values filled in. */
export function limitText(key: keyof typeof en, values: Record<string, string> = {}): string {
  const locale = (process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || 'en')
    .slice(0, 2)
    .toLowerCase();
  const words = catalogs[locale === 'es' ? 'es' : 'en'];
  return words[key].replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? '');
}

/** The sentence the agent reads for a crossed limit: it names the refused part. */
export const limitReason = (limit: Limit) =>
  limit.kind === 'unsure'
    ? limitText(`limits.unsure.${limit.unsure ?? 'mention'}`, { mention: limit.mention ?? '' })
    : limitText(`limits.${limit.kind}`, { part: limit.part.slice(0, 200) });
