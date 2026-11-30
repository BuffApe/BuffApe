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

export const hostPartSourcesSchema = z
  .object({
    'top.end': source.optional(),
    'agents.end': source.optional(),
    'top.below': source.optional(),
    'setup.end': source.optional(),
    'issues.top': source.optional(),
  })
  .strict();
export type HostPartSources = z.infer<typeof hostPartSourcesSchema>;
