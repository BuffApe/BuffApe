import { checkEvent, type EventName, sampleEvents } from '@buffcore/analytics';
import {
  type UsageReply,
  usageApi,
  usageBody,
  usageEventApi,
  usageEventBody,
  usageInstallApi,
  usageInstallBody,
  usageLogApi,
} from '@buffcore/contracts/workbench';
import { readState } from '../../community-state.ts';
import { offSwitches, sharing, track, type UsageOptions } from '../../usage.ts';
import { forgetUsage, resetId, settleInstall, setUsage } from '../../usage-actions.ts';
import { eventsListUrl, putOffUsage, usageAskDue } from '../../usage-ask.ts';
import { readLog } from '../../usage-log.ts';
import { BUFFCORE_RELEASE } from '../../version.ts';
import type { UiRoute } from './routes.ts';

/**
 * Usage sharing's studio routes (C7), for C8's page. Owner only, local only (hosted: off, and
 * writes refused).
 * - `GET /api/usage` → `UsageReply`: the answer, the off switches, the log's last 50 entries and
 *   the counts sent and queued.
 * - `POST /api/usage` `{ action: on | off | reset | forget }` → `UsageReply`; `on` and `forget`
 *   are the person's own press; `forget` answers 502 `{ error }` when the home didn't take it; after `reset` or `forget` the
 *   reply's `install` is the new ID, which the page keeps.
 * - `POST /api/usage/install` with the page's copy `{ id, since }`, or null when its storage is
 *   empty → `{ install, merged }`: C5's rule over that copy and the settings file's; the page
 *   keeps `install`. Two different IDs keep the older and record `install_merged { from }`; a copy
 *   dated before the last reset or forget is ignored (the settings file's ID wins, no merge).
 * - C8: the reply also says whether to `ask` now, with the package's `sample` and the `eventsUrl`;
 *   `{ action: 'later' }` is the ask's "Not now". `GET /api/usage/log` answers the whole log (the
 *   page's Export). `POST /api/usage/event` `{ name, props }` records one of the studio's own
 *   events (`STUDIO_EVENTS`), checked against the list, as `studio`; nothing without the yes.
 */

/** The events the studio's page may record through its server; every other comes from `ape` itself. */
export const STUDIO_EVENTS: readonly EventName[] = ['place_opened', 'error_shown', 'update_notice'];

const TAIL = 50;

export function usageOf(options: UsageOptions = {}): UsageReply {
  const log = readLog(options.home);
  return {
    answer: readState(options.home).usage,
    sharing: sharing(options),
    off: offSwitches(options.env),
    log: log.slice(-TAIL).map(({ name, at, props, state }) => ({ name, at, props, state })),
    sent: log.filter((entry) => entry.state === 'sent').length,
    queued: log.filter((entry) => entry.state === 'queued').length,
    ask: usageAskDue(options),
    sample: sampleEvents({ version: BUFFCORE_RELEASE, at: options.now?.() }).map(
      ({ name, at, props }) => ({ name, at, props: props as Record<string, string> }),
    ),
    eventsUrl: eventsListUrl(),
  };
}

const HOSTED: UsageReply = {
  answer: null,
  sharing: false,
  off: [],
  log: [],
  sent: 0,
  queued: 0,
  ask: false,
  sample: [],
  eventsUrl: null,
};

export function usageRoutes(options: UsageOptions = {}): UiRoute[] {
  const owner = { right: 'settings', own: true, origin: true } as const;
  return [
    {
      method: 'GET',
      path: usageApi,
      handle: async ({ hosted }) => ({ status: 200, body: hosted ? HOSTED : usageOf(options) }),
    },
    {
      method: 'POST',
      path: usageApi,
      ...owner,
      handle: async ({ hosted, body }) => {
        if (hosted) return { status: 409, body: HOSTED };
        const { action } = usageBody.parse(await body());
        if (action === 'later') putOffUsage(options);
        else if (action === 'on' || action === 'off') setUsage(action, options.home);
        if (action !== 'reset' && action !== 'forget')
          return { status: 200, body: usageOf(options) };
        if (action === 'forget') {
          const result = await forgetUsage(options);
          if (result !== 'forgotten') return { status: 502, body: { error: result } };
        } else resetId(options);
        const install = readState(options.home).install ?? undefined;
        return { status: 200, body: { ...usageOf(options), install } };
      },
    },
    {
      method: 'POST',
      path: usageInstallApi,
      ...owner,
      handle: async ({ hosted, body }) => {
        if (hosted) return { status: 409, body: { error: 'hosted' } };
        const settled = settleInstall(usageInstallBody.parse(await body()), options);
        return { status: 200, body: { install: settled.install, merged: !!settled.merged } };
      },
    },
    {
      method: 'GET',
      path: usageLogApi,
      handle: async ({ hosted }) => ({ status: 200, body: hosted ? [] : readLog(options.home) }),
    },
    {
      method: 'POST',
      path: usageEventApi,
      ...owner,
      handle: async ({ hosted, body }) => {
        if (hosted) return { status: 409, body: { error: 'hosted' } };
        const { name, props } = usageEventBody.parse(await body());
        const at = new Date().toISOString();
        const sent = { ...props, surface: 'studio' };
        const checked =
          STUDIO_EVENTS.includes(name as EventName) && checkEvent({ name, at, props: sent });
        // The check drops a property the list doesn't name: here that refuses the whole event.
        if (!checked || Object.keys(checked.props).length !== Object.keys(sent).length)
          return { status: 400, body: { error: 'invalid' } };
        track(name as EventName, sent as never, options);
        return { status: 202, body: {} };
      },
    },
  ];
}
