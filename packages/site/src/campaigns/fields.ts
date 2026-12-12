// A campaign page's dates (CT16): when it starts and ends, and where its path leads after. Three
// optional fields on the page kind, drawn by the editor's generic form. A date carries its time
// zone and is stored in UTC. `afterEnd` is a path on this site in the page's language (`/pricing`)
// or a record's ID, never another host: a target outside the site can't be written.
import { pathAllowed } from '@buffcore/contracts/content';
import { z } from 'zod';

/** A date and time with its zone (`2027-01-31T23:59:00-05:00`), kept in UTC. */
const when = z.iso
  .datetime({ offset: true })
  .transform((value) => new Date(value).toISOString())
  .optional();

/** A path a page may take on this site, or a record's ID. */
const target = z
  .string()
  .refine((value) => pathAllowed(value) || z.uuid().safeParse(value).success)
  .optional();

export const campaignFields = { campaignStart: when, campaignEnd: when, afterEnd: target };

/** The campaign fields as stored. */
export interface CampaignFields {
  campaignStart?: string;
  campaignEnd?: string;
  afterEnd?: string;
}
