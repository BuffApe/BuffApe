// The waitlist extension's routes, shared by its server, its console section and its launch page.
// The public ones live under /v1/ext/waitlist/, the console's under /v1/admin/ext/waitlist/.
import { cursorQuery, ok, page, route, zId } from '@buffcore/contracts';
import { z } from 'zod';

/** One person on the list, as the console reads it. */
export const WaitlistEntry = z.object({
  id: zId,
  email: z.string(),
  source: z.string().nullable(),
  referrals: z.number().int(),
  joinedAt: z.iso.datetime(),
  confirmedAt: z.iso.datetime().nullable(),
  invitedAt: z.iso.datetime().nullable(),
});
export type WaitlistEntry = z.infer<typeof WaitlistEntry>;

/** Sign-ups by where they came from (`null`: no `?src=`). */
export const SourceCount = z.object({
  source: z.string().nullable(),
  joined: z.number().int(),
  invited: z.number().int(),
});
export type SourceCount = z.infer<typeof SourceCount>;

/** The person's own status, from the link emailed to them. */
export const WaitlistStatus = z.object({
  /** Their place among those waiting (1 is next); null once invited. */
  place: z.number().int().nullable(),
  /** Everyone waiting, them included. */
  waiting: z.number().int(),
  referrals: z.number().int(),
  referralCode: z.string(),
  /** The launch page with their code, on the app's address: the link they share. */
  referralLink: z.string(),
  invited: z.boolean(),
});
export type WaitlistStatus = z.infer<typeof WaitlistStatus>;

/** A status link's token: the entry and its check, `<id>.<mac>`. */
const statusToken = z.object({ token: z.string().min(1).max(80) });

export const joinWaitlist = route({
  method: 'POST',
  path: '/v1/ext/waitlist/join',
  access: 'public',
  body: z.object({
    email: z.email().max(254),
    /** The referral code from the link they came through. */
    ref: z.string().max(32).optional(),
    /** `?src=` from the launch page's address; kept only when it is a short word. */
    src: z.string().max(64).optional(),
    /** The honeypot: a field people never see. A bot that fills it is answered, never kept. */
    website: z.string().max(500).optional(),
  }),
  response: ok,
  // Bot protection with no third party: the honeypot, and this limit per client address.
  limit: { tries: 10, seconds: 600 },
  carries: ['contact'],
  name: 'join',
  description:
    'Join the waitlist with an email address. The answer is the same whether the address is new or already on the list; the link to the person’s status is emailed to them.',
  closedBecause: "A person's waitlist link or sign-up",
});

export const getStatus = route({
  method: 'GET',
  path: '/v1/ext/waitlist/status/:token',
  access: 'public',
  params: statusToken,
  response: WaitlistStatus,
  name: 'get_status',
  description:
    'A person’s place and referral code, from the link emailed to them. Opening it confirms their address.',
  closedBecause: "A person's waitlist link or sign-up",
});

export const leaveWaitlist = route({
  method: 'DELETE',
  path: '/v1/ext/waitlist/status/:token',
  access: 'public',
  params: statusToken,
  response: ok,
  name: 'leave',
  description: 'Leave the waitlist: the person’s entry is deleted, from the link emailed to them.',
  closedBecause: "A person's waitlist link or sign-up",
});

export const listEntries = route({
  method: 'GET',
  path: '/v1/admin/ext/waitlist/entries',
  query: cursorQuery,
  response: page(WaitlistEntry),
  roles: ['owner'],
  name: 'list_entries',
  audit: 'sensitive-read',
  carries: ['contact'],
  description: 'Everyone on the waitlist, newest first. Opening it is an audited sensitive read.',
  closedBecause: "An operator's console action",
});

export const getSummary = route({
  method: 'GET',
  path: '/v1/admin/ext/waitlist/summary',
  response: z.object({
    waiting: z.number().int(),
    unconfirmed: z.number().int(),
    invited: z.number().int(),
    sources: z.array(SourceCount),
  }),
  roles: ['owner'],
  name: 'get_summary',
  description: 'How many wait, have not confirmed, and were invited; and sign-ups by source.',
  closedBecause: "An operator's console action",
});

export const inviteNext = route({
  method: 'POST',
  path: '/v1/admin/ext/waitlist/invites',
  body: z.object({ count: z.number().int().min(1).max(500) }),
  response: z.object({ invited: z.number().int() }),
  roles: ['owner'],
  name: 'invite_next',
  action: { risk: 'high', alwaysHuman: true },
  mcp: true,
  description:
    'Invite the next people on the waitlist, in their order, and email each an invitation. Always a person’s decision: a machine or an agent may only propose it.',
});
