import {
  MAINTENANCE_SWITCH,
  type SwitchRow,
  type switchOff,
  type switchOn,
} from '@buffcore/contracts/ops';
import type { InferEntity } from '@buffcore/db';
import { type App, type Ctx, type Describe, has, notFound, translateOr } from '@buffcore/server';
import { OpsSwitch } from './entities.ts';

/**
 * Kill switches: one per AI purpose, plus the ones modules name in their manifest's `switches`.
 * A switch is on until someone switches it off. Work checks `isOff` and, while off, answers with
 * its fallback (`ai.run` answers `killed`).
 */

/** How long an API instance trusts what it read: a change reaches every instance within this. */
export const SWITCH_CACHE_MS = 5_000;

/** A declared switch; `message` is its description's key in its module's catalog. */
type Declared = Pick<SwitchRow, 'key' | 'kind' | 'description'> & { message: string };

/**
 * Every switch in the composition, in module order: each module's purposes, then its own switches.
 * A description reads in the reader's language from the declaring module's
 * `<module>.switches.<switch key>` when its catalog has it; else it shows as declared.
 */
export function declaredSwitches(app: App): Declared[] {
  const seen = new Set<string>();
  const list: Declared[] = [];
  for (const m of app.modules) {
    const purposes = (m.purposes ?? []).map((p) => ({
      key: p.key,
      kind: 'purpose' as const,
      description: p.description ?? '',
      message: `${m.key}.switches.${p.key}`,
    }));
    const own = Object.entries(m.switches ?? {}).map(([key, s]) => ({
      key,
      kind: 'module' as const,
      description: s.description,
      message: `${m.key}.switches.${key}`,
    }));
    for (const s of [...purposes, ...own]) {
      if (seen.has(s.key)) throw new Error(`Kill switch "${s.key}" is declared twice`);
      seen.add(s.key);
      list.push(s);
    }
  }
  return list;
}

/** The switches that are off, by key, each with its "back by" time (null when none was given). */
type OffSwitches = Map<string, Date | null>;

const cache = new WeakMap<App, { at: number; off: OffSwitches }>();

async function offSwitches(app: App): Promise<OffSwitches> {
  const hit = cache.get(app);
  if (hit && Date.now() - hit.at < SWITCH_CACHE_MS) return hit.off;
  const rows = await app.orm.em.fork().find(OpsSwitch, { off: true });
  const off: OffSwitches = new Map(rows.map((r) => [r.key, r.backBy ?? null]));
  cache.set(app, { at: Date.now(), off });
  return off;
}

/**
 * Whether this work is switched off, and while off when the Owner expects it back (`backBy`, set
 * only when they gave one). Read through a cache of a few seconds, so it costs nothing on a hot
 * path. An undeclared key throws, so a typo can't leave work running that an operator thinks they
 * stopped.
 */
export async function switchState(
  ctx: Pick<Ctx, 'app'>,
  key: string,
): Promise<{ off: boolean; backBy: Date | null }> {
  const { app } = ctx;
  if (!declaredSwitches(app).some((s) => s.key === key))
    throw new Error(`Undeclared kill switch "${key}"`);
  // `ops` is core; only a test's partial composition leaves it out, and then nothing is off.
  if (!has(app, 'ops')) return { off: false, backBy: null };
  const off = await offSwitches(app);
  return { off: off.has(key), backBy: off.get(key) ?? null };
}

/** Whether this work is switched off: `if (await isOff(ctx, 'exports')) …` (see `switchState`). */
export async function isOff(ctx: Pick<Ctx, 'app'>, key: string): Promise<boolean> {
  return (await switchState(ctx, key)).off;
}

const toRow = (t: Ctx['t'], s: Declared, row?: InferEntity<typeof OpsSwitch>): SwitchRow => ({
  key: s.key,
  kind: s.kind,
  description: translateOr(t, s.message, s.description),
  off: row?.off ?? false,
  changedAt: row?.changedAt.toISOString() ?? null,
  changedBy: row?.changedBy ?? null,
  ...(row?.off && row.backBy ? { backBy: row.backBy.toISOString() } : {}),
});

/** Every switch with its state, for Operations › Kill switches and the banner while any is off. */
export async function switchRows(ctx: Ctx): Promise<SwitchRow[]> {
  const changed = new Map((await ctx.em.find(OpsSwitch, {})).map((r) => [r.key, r]));
  return declaredSwitches(ctx.app).map((s) => toRow(ctx.t, s, changed.get(s.key)));
}

/**
 * Switch work off or back on (an always-human Owner action; the server audits the route). This
 * instance sees the change at once, others within `SWITCH_CACHE_MS`. Off may say when it should be
 * back (`backBy`, shown by maintenance mode); switching on clears it.
 */
export async function setSwitch(
  ctx: Ctx,
  key: string,
  off: boolean,
  backBy?: string,
): Promise<SwitchRow> {
  const declared = declaredSwitches(ctx.app).find((s) => s.key === key);
  if (!declared) throw notFound({ switch: key });
  const row = await ctx.em.upsert(OpsSwitch, {
    key,
    off,
    changedAt: new Date(),
    changedBy: ctx.actor?.id ?? 'system',
    backBy: off && backBy ? new Date(backBy) : null,
  });
  cache.delete(ctx.app);
  return toRow(ctx.t, declared, row);
}

/**
 * What switching changes, for the AI draft a machine's or an agent's call opens: the switches are
 * offered, and such a call always waits for a person (AUTOMATION.md).
 */
export const describeSwitchOff: Describe<typeof switchOff> = async ({ params }, ctx) => ({
  effects: [
    params.switch === MAINTENANCE_SWITCH
      ? ctx.t('ops.effects.appsOff')
      : ctx.t('ops.effects.switchOff', { key: params.switch }),
  ],
  undo: ctx.t('ops.undo.switchOff', { key: params.switch }),
});

export const describeSwitchOn: Describe<typeof switchOn> = async ({ params }, ctx) => ({
  effects: [
    params.switch === MAINTENANCE_SWITCH
      ? ctx.t('ops.effects.appsOn')
      : ctx.t('ops.effects.switchOn', { key: params.switch }),
  ],
  undo: ctx.t('ops.undo.switchOn', { key: params.switch }),
});
