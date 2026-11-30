import { createHmac, timingSafeEqual } from 'node:crypto';
import type { App, Ctx } from '@buffcore/server';
import { AppError } from '@buffcore/server';
import { Affiliate, Link } from './entity.ts';
import { settings } from './settings.ts';

export const COOKIE = 'affiliates_ref';
export const WINDOW = 90 * 86_400_000;
const mac = (app: App, value: string) =>
  createHmac('sha256', app.env.APE_AUTH_SECRET)
    .update(`affiliates.click:${value}`)
    .digest('base64url');
export const tokenOf = (app: App, code: string, at: number) => {
  const value = `${code}.${at}`;
  return `${value}.${mac(app, value)}`;
};

export function referralOf(app: App, token: string | undefined, at: Date): string | null {
  if (!token || token.length > 180) return null;
  const [code, time, given, ...rest] = token.split('.');
  if (!code || !time || !given || rest.length || !/^[a-zA-Z0-9_-]{8,64}$/.test(code)) return null;
  const clicked = Number(time);
  if (!Number.isSafeInteger(clicked) || clicked > +at || +at - clicked > WINDOW) return null;
  const expected = Buffer.from(mac(app, `${code}.${time}`));
  const received = Buffer.from(given);
  return expected.length === received.length && timingSafeEqual(expected, received) ? code : null;
}

export async function activeAffiliate(ctx: Ctx, id: string) {
  const affiliate = await ctx.em.findOne(Affiliate, { id, closedAt: null });
  if (!affiliate) throw new AppError('not_found');
  return affiliate;
}

export async function countClick(ctx: Ctx, code: string, to?: string) {
  const link = await ctx.em.findOne(Link, { code });
  if (!link) throw new AppError('not_found');
  await activeAffiliate(ctx, link.affiliateId);
  const location = new URL(to ?? settings(ctx.app).landingPath, ctx.app.env.APE_APP_URL);
  if (location.origin !== new URL(ctx.app.env.APE_APP_URL).origin)
    throw new AppError('bad_request');
  await ctx.em.execute('update affiliates_links set clicks = clicks + 1 where id = ?', [link.id]);
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  return {
    location: location.href,
    cookie: `${COOKIE}=${tokenOf(ctx.app, code, Date.now())}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${WINDOW / 1000}${secure}`,
  };
}
