import {
  CheckItem,
  CheckResult,
  ITEMS_SHOWN,
  type ModuleLine,
  type ModuleStatus,
  WORST_FIRST,
} from '@buffcore/contracts/ops';
import { type App, type Ctx, registry, translateOr } from '@buffcore/server';

/**
 * Operations › Status's lines from modules and extensions (BR3): each adds checks to ops'
 * registry, `contributes: [statusChecks.add({ 'payments.events': { name, check, screen } })]`,
 * keyed under its own key. Status runs every check on read, in parallel: one that throws, answers
 * out of shape or takes over 2 seconds is `unknown`, never healthy.
 */
export interface StatusCheck {
  /** Its name: a string in the contributor's catalog (`payments.status.events`). */
  name: string;
  /**
   * What it watches, now. Format `value` in the reader's language (`ctx.t`, `Intl`). An
   * extension's runs as the extension: `outbound(ctx)` reaches only its granted hosts. One answer
   * is one line; a list is one line per item (machines, devices) that come and go at run time:
   * the line's key is `<check key>.<item key>`, its name the item's own, shown as given.
   */
  check: (ctx: Ctx) => Promise<CheckResult | CheckItem[]>;
  /** The console screen that explains the line, e.g. `/ext/payments`. */
  screen?: string;
}

export const statusChecks = registry<StatusCheck>('ops.checks');

/** A catalog key's shape (`payments.status.events`), as against a plain name (`Queue`). */
const MESSAGE_KEY = /^[\w-]+(\.[\w-]+)+$/;

/** How long a check may take before its line is `unknown`. */
export const CHECK_TIMEOUT_MS = 2_000;

const rank = (state: ModuleLine['state']) => WORST_FIRST.indexOf(state);

// The checks that failed on their last run, by app: a failure is logged once, not on every read.
const failing = new WeakMap<App, Set<string>>();

/** A list answer's lines: the worst first (then by name), at most `ITEMS_SHOWN`, then "and N more". */
function itemLines(ctx: Ctx, key: string, def: StatusCheck, answer: unknown[]): ModuleLine[] {
  const items = answer.map((item) => CheckItem.parse(item));
  // Duplicate keys are out of shape; so is `more`, which the "and N more" line takes.
  if (new Set(items.map((i) => i.key)).size < items.length) throw new Error('duplicate item keys');
  if (items.some((i) => i.key === 'more')) throw new Error('item key "more" is taken');
  items.sort((a, b) => rank(a.state) - rank(b.state) || a.name.localeCompare(b.name));
  const line = (item: CheckItem): ModuleLine => {
    const { key: itemKey, screen, ...rest } = item;
    const own = screen ?? def.screen;
    return { ...rest, key: `${key}.${itemKey}`, ...(own ? { screen: own } : {}) };
  };
  const shown = items.slice(0, ITEMS_SHOWN).map(line);
  const rest = items.slice(ITEMS_SHOWN);
  if (rest[0]) {
    const more = { key: `${key}.more`, name: ctx.t('ops.status.more', { count: rest.length }) };
    shown.push({ ...more, state: rest[0].state, ...(def.screen ? { screen: def.screen } : {}) });
  }
  return shown;
}

/** Run one check: its lines, or one `unknown` on a throw, an answer out of shape or a timeout. */
async function run(ctx: Ctx, key: string, def: StatusCheck): Promise<ModuleLine[]> {
  const line = {
    key,
    // A catalog key no catalog has shows the check's key, never raw; a plain name shows as given.
    name: translateOr(ctx.t, def.name, MESSAGE_KEY.test(def.name) ? key : def.name),
    ...(def.screen ? { screen: def.screen } : {}),
  };
  const failed = failing.get(ctx.app) ?? new Set<string>();
  failing.set(ctx.app, failed);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), CHECK_TIMEOUT_MS);
  });
  try {
    const answer = await Promise.race([Promise.resolve().then(() => def.check(ctx)), late]);
    if (answer === 'late') return [{ ...line, state: 'unknown' }];
    const lines = Array.isArray(answer)
      ? itemLines(ctx, key, def, answer)
      : [{ ...line, ...CheckResult.parse(answer) }];
    failed.delete(key);
    // No items: the check's own line, off (nothing to watch is not a problem, nor healthy).
    return lines.length ? lines : [{ ...line, state: 'off' }];
  } catch (error) {
    // Its name only: a message can quote what the check read.
    if (!failed.has(key)) {
      failed.add(key);
      ctx.log.warn(
        { check: key, error: error instanceof Error ? error.name : typeof error },
        'status check failed',
      );
    }
    return [{ ...line, state: 'unknown' }];
  } finally {
    clearTimeout(timer);
  }
}

/** The contributor of each check, from the composition's record of who added what. */
function contributors(app: App): Map<string, string> {
  return new Map(
    app.composition.contributions
      .filter((c) => c.to === statusChecks.name)
      .flatMap((c) => c.keys.map((key) => [key, c.from] as const)),
  );
}

/** Every check's line, run now, by module: the modules and their lines worst first. */
export async function moduleLines(ctx: Ctx): Promise<ModuleStatus[]> {
  const from = contributors(ctx.app);
  const lines = await Promise.all(
    [...statusChecks.entries(ctx.app)].map(async ([key, def]) => {
      const module = from.get(key) ?? '';
      // Its own entity manager; an extension's as the extension (as its handlers and jobs run).
      const own = { ...ctx, em: ctx.em.fork() };
      const as = ctx.app.composition.extensions.has(module) ? { ...own, extension: module } : own;
      return { module, lines: await run(as, key, def) };
    }),
  );
  const groups = new Map<string, ModuleLine[]>();
  for (const { module, lines: own } of lines)
    groups.set(module, [...(groups.get(module) ?? []), ...own]);
  const worst = (g: ModuleStatus) => Math.min(...g.lines.map((l) => rank(l.state)));
  return [...groups]
    .map(([key, group]) => {
      return {
        key,
        name: translateOr(ctx.t, `${key}.name`, key),
        lines: group.sort((a, b) => rank(a.state) - rank(b.state)),
      };
    })
    .sort((a, b) => worst(a) - worst(b));
}
