import { z } from 'zod';

/** A root-relative URL stays on the studio's origin in the browser. */
export const studioRelativeUrlSchema = z
  .string()
  .min(1)
  .refine((value) => {
    if (!value.startsWith('/') || value.startsWith('//') || /[\\\p{Cc}]/u.test(value)) return false;
    return new URL(value, 'https://studio.invalid').origin === 'https://studio.invalid';
  }, 'A host part needs a root-relative same-origin URL');

/** Host-owned module URLs, resolved against the page's origin, never product configuration. */
const source = studioRelativeUrlSchema;

/** A host's own words, already localized: one line of plain text. */
const hostLabel = z
  .string()
  .min(1)
  .max(40)
  .refine((value) => value.trim() === value && !/\p{Cc}/u.test(value), 'One line of plain text');

/** A host rail entry: at the rail's end, it opens its module on the `page` place. */
export const hostRailEntrySchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/),
    label: hostLabel,
    source,
    /** One of the studio's icon names (`users`, `monitor`, …); an unknown name draws the default. */
    icon: z
      .string()
      .regex(/^[a-z][a-z-]{0,39}$/)
      .optional(),
  })
  .strict();
export type HostRailEntry = z.infer<typeof hostRailEntrySchema>;

export const hostPartSourcesSchema = z
  .object({
    'top.end': source.optional(),
    'agents.end': source.optional(),
    'top.below': source.optional(),
    'setup.end': source.optional(),
    'issues.top': source.optional(),
    'side:prototype': source.optional(),
    'approve:release': source.optional(),
    'card:server': source.optional(),
    rail: z
      .array(hostRailEntrySchema)
      .max(8)
      .refine(
        (entries) => new Set(entries.map((entry) => entry.id)).size === entries.length,
        'Rail entry ids are unique',
      )
      .optional(),
    /** The host's name: the heading over its rail entries and the badge on its modules in cards. */
    label: hostLabel.optional(),
  })
  .strict();
export type HostPartSources = z.infer<typeof hostPartSourcesSchema>;
/** The module places named by URL; `rail` and `label` are the map's other keys. */
export type HostModulePlace = Exclude<keyof HostPartSources, 'rail' | 'label'>;

/** What a place with a subject passes to its module, as plain JSON: never state, a token or a dispatcher. */
export interface HostSubjects {
  /** The change and the version shown beside a prototype. */
  'side:prototype': { change: string; version: string };
  /**
   * The release being approved. `approval` is absent today; it is filled once release approval
   * records exist.
   */
  'approve:release': { release: string; approval?: unknown };
  /** The server on the card, as the card draws it. */
  'card:server': Record<string, unknown>;
}
