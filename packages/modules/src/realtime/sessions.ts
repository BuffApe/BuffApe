import { createHash, randomBytes } from 'node:crypto';
import type { LiveSessionRow, LiveSessionStart } from '@buffcore/contracts/realtime';
import type { InferEntity } from '@buffcore/db';
import {
  type Actor,
  type App,
  AppError,
  type Ctx,
  forbidden,
  has,
  notFound,
} from '@buffcore/server';
import { refuseUnconsented } from '../consent/index.ts';
import { previewSubject } from '../identity/index.ts';
import { findProfiles, refusePaused } from '../profiles/index.ts';
import { realtimeConfig } from './config.ts';
import { RtSession } from './entities.ts';

/** The realtime module's refusals. Each message key is in `locales/`. */
export const previewProfile = new AppError({
  code: 'preview_profile',
  status: 400,
  messageKey: 'realtime.errors.previewProfile',
});

export const sessionEnded = new AppError({
  code: 'session_ended',
  status: 409,
  messageKey: 'realtime.errors.sessionEnded',
});

/** What a ticket holds: the session it opens, and who asked for it (the socket acts as them). */
export interface Ticket {
  sessionId: string;
  actor: Actor;
}

/** Redis keeps a hash of the ticket, never the ticket itself. */
const ticketKey = (app: App, ticket: string) =>
  `${app.keyPrefix}rt:ticket:${createHash('sha256').update(ticket).digest('hex')}`;

/**
 * Start a live session for the signed-in person, for a profile if given, and give its first
 * ticket: what a product's start route answers. Who may start one for which profile is the
 * product's rule. A preview may only name a test profile (the profiles feature says which,
 * through identity's `previewSubject`), the same rule as the content preview. A preview token (the
 * admin's embedded app, on a start route with `preview: true`) starts only previews, for the test
 * profile its token shows. A device in profile mode (on a start route whose `actors` name its
 * kinds) starts sessions only for the profile it acts as, and none before a profile is picked.
 * None starts for a paused profile (`profile_paused`), nor for one that lacks a required consent,
 * whoever asks (`consent_required`, the device door's check).
 */
export async function startSession(
  ctx: Ctx,
  input: { profileId?: string | null | undefined; preview?: boolean | undefined } = {},
): Promise<LiveSessionStart> {
  if (!ctx.actor) throw new AppError('unauthenticated');
  const token = ctx.actor.preview;
  const profileId = ownProfile(ctx.actor, input.profileId ?? null);
  const preview = Boolean(token) || input.preview === true;
  if (token && (!profileId || profileId !== shownProfile(ctx.actor))) throw previewProfile;
  const subject = { type: PROFILE, id: profileId ?? '' };
  if (preview && profileId && !(await previewSubject.call(ctx.app, ctx, subject)))
    throw previewProfile;
  if (profileId) {
    await refusePaused(ctx, profileId);
    await refuseWithoutConsent(ctx, profileId);
  }
  const session = ctx.em.create(RtSession, { userId: ctx.actor.id, profileId, preview });
  await ctx.em.flush();
  return { sessionId: session.id, wsTicket: await createTicket(ctx, session.id) };
}

/**
 * Refuse a profile without its required consents, read in the profile's own account whoever names
 * it (a member, an operator, the profile itself). An unknown ID counts as a profile without an
 * account, so a required kind refuses it. A product without profiles has none to check.
 */
async function refuseWithoutConsent(ctx: Ctx, profileId: string): Promise<void> {
  if (!has(ctx.app, 'profiles')) return;
  const [profile] = await findProfiles(ctx.em, [profileId]);
  await refuseUnconsented(ctx, { profileId, accountId: profile?.accountId ?? null });
}

/** The actor kinds `devices` adds, and the subject type of a profile. */
const DEVICE = 'device';
const PROFILE = 'profile';

/** A profile's session is for itself, whatever it names; a device with no profile picked starts none. */
function ownProfile(actor: Actor, profileId: string | null): string | null {
  if (actor.kind === DEVICE) throw forbidden();
  if (actor.kind !== PROFILE) return profileId;
  if (profileId !== null && profileId !== actor.id) throw forbidden();
  return actor.id;
}

/** The test profile a preview token shows, if any. */
const shownProfile = (actor: Actor): string | undefined => {
  const subject = actor.preview?.subject;
  return subject?.type === PROFILE ? subject.id : undefined;
};

/**
 * A single-use ticket to open the session's socket, for the person who started it, working for
 * the product's `ticketSeconds`. Refused once the session has ended. A preview token gets one only
 * for a preview of its own test profile, never for its operator's other sessions.
 */
export async function createTicket(ctx: Ctx, sessionId: string): Promise<string> {
  if (!ctx.actor) throw new AppError('unauthenticated');
  const session = await ctx.em.findOne(RtSession, { id: sessionId });
  if (!session || session.userId !== ctx.actor.id) throw notFound();
  const token = ctx.actor.preview;
  if (token && !(session.preview && session.profileId === shownProfile(ctx.actor))) {
    throw notFound();
  }
  if (session.endedAt) throw sessionEnded;
  const ticket = randomBytes(32).toString('base64url');
  const stored: Ticket = { sessionId, actor: ctx.actor };
  const seconds = realtimeConfig(ctx.app).ticketSeconds;
  await ctx.app.redis.set(ticketKey(ctx.app, ticket), JSON.stringify(stored), 'EX', seconds);
  return ticket;
}

/** Use a ticket: what it opens, or null when it is unknown, used or expired. It works once. */
export async function takeTicket(app: App, ticket: unknown): Promise<Ticket | null> {
  if (typeof ticket !== 'string' || ticket.length > 100) return null;
  const stored = await app.redis.getdel(ticketKey(app, ticket));
  return stored ? (JSON.parse(stored) as Ticket) : null;
}

/** Record how a session ended. */
export async function markEnded(app: App, sessionId: string, outcome: string): Promise<void> {
  await app.orm.em
    .fork()
    .nativeUpdate(RtSession, { id: sessionId, endedAt: null }, { endedAt: new Date(), outcome });
}

export const toSessionRow = (s: InferEntity<typeof RtSession>): LiveSessionRow => ({
  id: s.id,
  userId: s.userId,
  profileId: s.profileId ?? null,
  preview: s.preview,
  startedAt: s.startedAt.toISOString(),
  endedAt: s.endedAt?.toISOString() ?? null,
  outcome: s.outcome ?? null,
});
