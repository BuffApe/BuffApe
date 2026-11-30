// The daily cap's alert (AI_GATEWAY.md): a purpose reaching its daily cost cap opens one `alert` in
// Inbox › Alerts for that day. The next day's first call, or a new profile version, closes it.
import type { EntityManager } from '@buffcore/db';
import type { Actor, Ctx } from '@buffcore/server';
import { openItem, openItemAbout, resolveByRef } from '../inbox/index.ts';

export const ALERT = 'alert';

/** What a cap alert is about: the purpose. One open at a time. */
export const capRef = (purpose: string) => `daily_cap:${purpose}`;

/** The alert opens and closes by itself. */
const SYSTEM: Actor = { kind: 'system', id: 'system' };

export interface CapState {
  /** What the purpose spent today, as the database counts the day. */
  spent: number;
  /** Today, `YYYY-MM-DD`, as the database counts it. */
  day: string;
  /** The purpose's open cap alert: today's (its `detail.day`), an earlier day's, or none. */
  alert: 'today' | 'earlier' | null;
}

/**
 * Today's spend and the purpose's open cap alert, read at once (two queries side by side): the
 * one wait the cap check has always cost, so a call that isn't capped pays nothing more.
 */
export async function capState(ctx: Ctx, purpose: string): Promise<CapState> {
  const [[row], alert] = await Promise.all([
    ctx.app.orm.em.fork().execute<{ spent: string | null; day: string }[]>(
      `select (select sum(cost_micro_usd) from ai_calls
         where purpose = ? and at >= date_trunc('day', now())) as spent,
       to_char(date_trunc('day', now()), 'YYYY-MM-DD') as day`,
      [purpose],
    ),
    openItemAbout({ em: ctx.app.orm.em.fork() }, capRef(purpose), ALERT),
  ]);
  const day = row?.day ?? '';
  return {
    spent: Number(row?.spent ?? 0),
    day,
    alert: alert ? (alert.detail.day === day ? 'today' : 'earlier') : null,
  };
}

/** Closes the purpose's open cap alert, by itself: `next_day` or `new_version`. */
export const closeCapAlert = (em: EntityManager, purpose: string, resolution: string) =>
  resolveByRef({ em, actor: SYSTEM }, capRef(purpose), resolution);

/**
 * Keeps the alert in step with the call: capped with no alert from today opens one (closing
 * yesterday's); not capped closes an open one. Nothing to change, nothing runs. Two capped calls
 * at once take turns on a lock, so they open one alert. It says the purpose, the day and the cap,
 * never anything from the call.
 */
export async function keepCapAlert(
  ctx: Ctx,
  purpose: string,
  cap: number,
  state: CapState,
): Promise<void> {
  const capped = state.spent >= cap;
  if (!capped) {
    if (state.alert) await closeCapAlert(ctx.app.orm.em.fork(), purpose, 'next_day');
    return;
  }
  if (state.alert === 'today') return;
  await ctx.app.orm.em.fork().transactional(async (em) => {
    await em.execute('select pg_advisory_xact_lock(hashtext(?))', [capRef(purpose)]);
    const open = await openItemAbout({ em }, capRef(purpose), ALERT);
    if (open && open.detail.day === state.day) return;
    if (open) await closeCapAlert(em, purpose, 'next_day');
    await openItem(
      { ...ctx, em },
      {
        kind: ALERT,
        subject: `Daily cost cap reached: ${purpose}, ${state.day}`,
        ref: capRef(purpose),
        detail: { type: 'daily_cap', purpose, day: state.day, capMicroUsd: cap },
      },
    );
  });
}
