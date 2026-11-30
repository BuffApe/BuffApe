import { createHash, randomBytes } from 'node:crypto';
import { PREVIEW_HEADER, type PreviewToken } from '@buffcore/contracts/content';
import { type Actor, type App, AppError, type Ctx, notFound, type Subject } from '@buffcore/server';
import { previewSubject } from '../identity/index.ts';
import { ContentSet } from './entities.ts';
import { previewInvalid, previewProfile } from './errors.ts';

/**
 * Preview tokens: the embedded app in the admin console signs in with one instead of a cookie.
 * A token acts as the operator's own user, with no accounts, for 15 minutes; it only reads (the
 * server refuses a preview on admin routes, and on writes but those a route opens to previews with
 * `preview: true`, such as starting a live session). Redis keeps a hash of the token, never
 * the token itself, and the token route is never replayed for an idempotency key (`noReplay`).
 * A profile it names must be a test profile: the package that owns profiles says so (identity's
 * `previewSubject`), and with no answer the token is refused. The token's actor carries it as the
 * preview's subject.
 */

const TTL_SECONDS = 15 * 60;

interface Stored {
  userId: string;
  setId?: string;
  /** The test profile it shows, if any (`profileId` from tokens made before F2.5). */
  subject?: Subject;
  profileId?: string;
}

/** The API names the profile a preview shows (`profileId`); the actor holds it as a subject. */
const profileSubject = (id: string): Subject => ({ type: 'profile', id });

const redisKey = (app: App, token: string) =>
  `${app.keyPrefix}preview:${createHash('sha256').update(token).digest('hex')}`;

/** A new token for the signed-in operator, showing a set's drafts and a test profile if given. */
export async function createPreviewToken(
  ctx: Ctx,
  input: { setId?: string | undefined; profileId?: string | undefined },
): Promise<PreviewToken> {
  if (!ctx.actor) throw new AppError('unauthenticated');
  const { setId, profileId } = input;
  const subject = profileId ? profileSubject(profileId) : undefined;
  if (setId && !(await ctx.em.count(ContentSet, { id: setId }))) throw notFound();
  if (subject && !(await previewSubject.call(ctx.app, ctx, subject))) throw previewProfile;
  const stored: Stored = {
    userId: ctx.actor.id,
    ...(setId ? { setId } : {}),
    ...(subject ? { subject } : {}),
  };
  const token = randomBytes(32).toString('base64url');
  await ctx.app.redis.set(redisKey(ctx.app, token), JSON.stringify(stored), 'EX', TTL_SECONDS);
  return { token, expiresAt: new Date(Date.now() + TTL_SECONDS * 1000).toISOString() };
}

/**
 * The `server.authenticate` hook for previews: a request with the preview header is the
 * preview's, whatever cookie it also carries (identity skips it). An unknown or expired token is
 * refused rather than treated as anonymous, so the app can say the preview has ended.
 */
export async function authenticatePreview(
  request: { headers: Record<string, string | string[] | undefined> },
  app: App,
): Promise<Actor | null> {
  const token = request.headers[PREVIEW_HEADER];
  if (token === undefined) return null;
  if (typeof token !== 'string' || token.length > 100) throw previewInvalid;
  const found = await app.redis.get(redisKey(app, token));
  if (!found) throw previewInvalid;
  const { userId, setId, profileId, ...stored } = JSON.parse(found) as Stored;
  const subject = stored.subject ?? (profileId ? profileSubject(profileId) : undefined);
  return {
    kind: 'member',
    id: userId,
    accountIds: [],
    preview: { ...(setId ? { setId } : {}), ...(subject ? { subject } : {}) },
  };
}
