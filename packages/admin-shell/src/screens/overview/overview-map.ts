// The routes' answers as the Overview shows them (version P1): plain functions, the screen passes in
// what it read. The inbox has no counts route, so a view's count is its open items up to one page
// of 100, and "100+" past that.
import type { AiUsage } from '@buffcore/contracts/ai';
import type { WeeklySummary } from '@buffcore/contracts/automation';
import type { InboxRow } from '@buffcore/contracts/inbox';
import type { OpsStatus } from '@buffcore/contracts/ops';
import type { ServiceStatus } from '../../components/Badge.tsx';
import type { OverviewService, OverviewSpend, OverviewWeek } from './types.ts';

/** How many open items the Overview reads per view: one page, the most a list route gives. */
export const NEEDS_PAGE = 100;

/** A view's open items as read: one page, and whether there are more. */
export interface Counted {
  items: readonly InboxRow[];
  more: boolean;
}

/** Open high flags, oldest first (Safety's order lists high ones first, oldest first). */
export const pinnedOf = (flags: readonly InboxRow[]) =>
  flags.filter((f) => f.status === 'open' && f.severity === 'high');

/** Worst first: a group is as healthy as its worst part, and Unknown is never green. */
const RANK: ServiceStatus[] = ['down', 'degraded', 'unknown', 'healthy'];
export const worst = (states: readonly ServiceStatus[]): ServiceStatus =>
  RANK.find((s) => states.includes(s)) ?? 'unknown';

/** Names in the reader's language, by the keys below; a product's process by its own name. */
export type StatusWord =
  | 'api'
  | 'worker'
  | 'database'
  | 'redis'
  | 'ai'
  | 'email'
  | 'push'
  | 'backups';

/**
 * Status in a few lines: each process, the database and Redis, the AI providers as one line (worst
 * of them), each channel with a service on (`off` is left out), and the backups as one line (the
 * last backup and restore test, worst of them).
 */
export function servicesOf(
  status: OpsStatus,
  word: (key: StatusWord) => string,
): OverviewService[] {
  const named = (name: string) => (name === 'api' || name === 'worker' ? word(name) : name);
  return [
    ...status.processes.map((p) => ({ key: p.name, name: named(p.name), status: p.state })),
    ...status.stores.map((s) => ({
      key: s.key,
      name: word(s.key === 'database' ? 'database' : 'redis'),
      status: s.state,
    })),
    ...(status.ai.length
      ? [{ key: 'ai', name: word('ai'), status: worst(status.ai.map((a) => a.state)) }]
      : []),
    ...status.channels.flatMap((c) =>
      c.state === 'off' ? [] : [{ key: c.channel, name: word(c.channel), status: c.state }],
    ),
    ...(status.backups.length
      ? [
          {
            key: 'backups',
            name: word('backups'),
            status: worst(status.backups.map((b) => b.state)),
          },
        ]
      : []),
  ];
}

/** Today's and this month's spend; the cap is the sum of the daily caps, null when none is set. */
export function spendOf(usage: AiUsage): OverviewSpend {
  return {
    todayMicro: usage.today.costMicroUsd,
    capMicro: usage.caps.length ? usage.caps.reduce((sum, c) => sum + c.capMicroUsd, 0) : null,
    monthMicro: usage.thisMonth.costMicroUsd,
  };
}

/**
 * The latest weekly summary (`automation`) as the week panel shows it: its numbers, and its page in
 * the reader's language, or none (the numbers alone). Null until the first week's is written.
 */
export function weekOf(week: WeeklySummary | null): OverviewWeek | null {
  if (!week) return null;
  const { numbers: n } = week;
  return {
    from: week.from,
    to: week.to,
    activeUsers: n.activeUsers,
    sessions: n.sessions,
    reports: n.reports,
    flags: n.flags,
    aiCostMicro: n.aiCostMicro,
    newErrors: n.newErrors,
    summary: week.paragraphs ? { writtenAt: week.writtenAt, paragraphs: week.paragraphs } : null,
  };
}
