import type {
  NotificationChannel,
  QuietHours,
  NotificationSettings as SettingsView,
} from '@buffcore/contracts/notifications';
import type { EntityManager } from '@buffcore/db';
import { AppError, type Ctx, forbidden } from '@buffcore/server';
import { NotificationSettings } from './entities.ts';
import { channelsOf, kindsOf, mayTurnOff, type NotificationKind } from './kinds.ts';

/** What a person chose: channels turned off by kind, and quiet hours. */
export interface Settings {
  off: Readonly<Record<string, readonly NotificationChannel[]>>;
  quietHours: QuietHours | null;
}

/** Everything on, no quiet hours: a person's settings until they save some (and a device's). */
export const DEFAULT_SETTINGS: Settings = { off: {}, quietHours: null };

export async function settingsOf(em: EntityManager, userId: string): Promise<Settings> {
  const row = await em.findOne(NotificationSettings, { userId });
  return row ? { off: row.off, quietHours: row.quietHours ?? null } : DEFAULT_SETTINGS;
}

export const isOff = (settings: Settings, kind: string, channel: NotificationChannel) =>
  settings.off[kind]?.includes(channel) ?? false;

/** Seconds since midnight in a time zone. */
function secondsInto(now: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(now);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return part('hour') * 3600 + part('minute') * 60 + part('second');
}

const secondsOf = (time: string) => Number(time.slice(0, 2)) * 3600 + Number(time.slice(3, 5)) * 60;

/**
 * When the quiet hours `now` falls in end, or null when it falls outside them. Read in the
 * person's time zone, by the clock: on a night the clocks change, they may end an hour off.
 */
export function quietUntil(now: Date, quiet: QuietHours | null): Date | null {
  if (!quiet || quiet.from === quiet.to) return null;
  const at = secondsInto(now, quiet.timeZone);
  const from = secondsOf(quiet.from);
  const to = secondsOf(quiet.to);
  const inside = from < to ? at >= from && at < to : at >= from || at < to;
  if (!inside) return null;
  const wholeSecond = Math.floor(now.getTime() / 1000) * 1000;
  return new Date(wholeSecond + ((to - at + 86_400) % 86_400) * 1000);
}

/** The signed-in member or operator; settings are a person's, by user. */
function personOf(ctx: Ctx): { kind: 'member' | 'operator'; id: string } {
  const actor = ctx.actor;
  if (actor?.kind === 'member' || actor?.kind === 'operator') {
    return { kind: actor.kind as 'member' | 'operator', id: actor.id };
  }
  throw forbidden();
}

/** The kinds a person may turn off: those that may reach them, with the channels sent here. */
function kindsFor(ctx: Ctx, recipient: 'member' | 'operator') {
  const kinds: { kind: NotificationKind; channels: NotificationChannel[] }[] = [];
  for (const kind of kindsOf(ctx.app).values()) {
    const channels = channelsOf(ctx.app, kind);
    if (mayTurnOff(kind) && kind.to.includes(recipient) && channels.length > 0) {
      kinds.push({ kind, channels });
    }
  }
  return kinds;
}

function view(ctx: Ctx, recipient: 'member' | 'operator', settings: Settings): SettingsView {
  return {
    kinds: kindsFor(ctx, recipient).map(({ kind, channels }) => ({
      key: kind.key,
      label: kind.label ? ctx.t(kind.label) : kind.key,
      channels,
      off: channels.filter((channel) => isOff(settings, kind.key, channel)),
    })),
    quietHours: settings.quietHours,
  };
}

export async function getSettings(ctx: Ctx): Promise<SettingsView> {
  const person = personOf(ctx);
  return view(ctx, person.kind, await settingsOf(ctx.em, person.id));
}

/** Replace a person's settings. A kind they can't turn off, or a channel it lacks, is refused. */
export async function updateSettings(ctx: Ctx, input: Settings): Promise<SettingsView> {
  const person = personOf(ctx);
  const allowed = new Map(kindsFor(ctx, person.kind).map((k) => [k.kind.key, k.channels]));
  const off: Record<string, NotificationChannel[]> = {};
  for (const [key, channels] of Object.entries(input.off)) {
    const known = allowed.get(key);
    if (!known || channels.some((channel) => !known.includes(channel))) {
      throw new AppError('bad_request', { kind: key });
    }
    if (channels.length > 0) off[key] = [...new Set(channels)];
  }
  const settings = { off, quietHours: input.quietHours };
  await ctx.em.upsert(NotificationSettings, {
    userId: person.id,
    ...settings,
    updatedAt: new Date(),
  });
  return view(ctx, person.kind, settings);
}
