// The gate's insight steps: a seeded week of activity shows in Analytics, and the weekly summary
// (the fixture's page) is written for the Overview and emailed to the Owner; and the Spanish
// strings of the notes module, emptied, are drafted by `ape i18n translate`, approved as
// `ape review` approves, pulled into a copy of the catalog, and `ape i18n check` passes.
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import composition from '../../apps/playground/src/app.ts';
import { WEEK_PAGE } from '../../apps/playground/src/fixtures.ts';
import { checkReport } from '../../packages/cli/src/commands/i18n.ts';
import {
  pullStrings,
  translateStrings,
  waitForRun,
} from '../../packages/cli/src/commands/i18n-translate.ts';
import { REVIEWER } from '../../packages/cli/src/commands/review.ts';
import { uuidv7 } from '../../packages/db/src/index.ts';
import { writeSummary } from '../../packages/modules/src/automation/summary.ts';
import { publishSet } from '../../packages/modules/src/content/index.ts';
import { MINIMAL } from '../../packages/modules/src/identity/index.ts';
import type { Composition } from '../../packages/server/src/index.ts';
import { check, type Result, result } from '../gate-v05/result.ts';
import { type Stack, until } from './stack.ts';

const DAY = 86_400_000;
/** Three made-up members, active on some of the last seven days. */
const PEOPLE = [MINIMAL.member.id, uuidv7(), uuidv7()];

/** 7. A seeded week in Analytics, and the weekly summary written, shown and emailed. */
export async function week(s: Stack): Promise<Result> {
  const r = result();
  for (const [i, person] of PEOPLE.entries()) {
    for (let day = 1; day <= 7; day += i + 1) {
      await s.sql(
        `insert into events (id, name, at, received_at, actor_kind, actor_id, surface, app_version,
           platform, locale, props)
         values (?, 'app_opened', ?, now(), 'member', ?, 'app', '1.0.0', 'web', ?, '{}')`,
        [uuidv7(), new Date(Date.now() - day * DAY), person, i === 0 ? 'es' : 'en'],
      );
    }
  }
  const counts = (await s.owner('GET', '/v1/admin/analytics')).json;
  r.measured.analytics = { week: counts?.active?.week, languages: counts?.languages };
  check(r, counts?.active?.week === PEOPLE.length, 'Analytics counts the week’s people');

  await writeSummary(s.t.app.ctx({ actor: { kind: 'system', id: 'system' } }));
  const summary = (await s.owner('GET', '/v1/admin/automation/summary')).json?.week;
  r.measured.summary = { from: summary?.from, to: summary?.to, numbers: summary?.numbers };
  check(r, summary?.numbers?.activeUsers === PEOPLE.length, 'the summary counts the week');
  check(r, summary?.paragraphs?.[0] === WEEK_PAGE.en[0], 'the Overview shows the written page');
  const emailed = await until(
    async () => [...s.t.app.outbox, ...s.worker.outbox].filter((m) => m.to === MINIMAL.owner.email),
    (mails) => mails.some((m) => m.text.includes(WEEK_PAGE.en[0] as string)),
    15_000,
  ).catch(() => []);
  check(r, emailed.length > 0, 'the summary is emailed to the Owner');
  return r;
}

const NOTES_LOCALES = fileURLToPath(
  new URL('../../apps/playground/src/modules/notes/locales/', import.meta.url),
);

/** The composition with the notes module's Spanish replaced. */
const withNotesEs = (es: Record<string, string>): Composition => ({
  ...composition,
  modules: composition.modules.map((m) =>
    m.key === 'notes' ? { ...m, catalog: { ...m.catalog, es } } : m,
  ),
});

/** 8. Missing Spanish strings drafted, approved, pulled; then the check passes. */
export async function translate(s: Stack): Promise<Result> {
  const r = result();
  // A copy of the module's catalogs, its Spanish emptied: the repository's files stay as they are.
  const root = join(await mkdtemp(join(tmpdir(), 'gate-v06-')), 'product', 'api');
  const locales = join(root, 'src', 'modules', 'notes', 'locales');
  await mkdir(locales, { recursive: true });
  await copyFile(join(NOTES_LOCALES, 'en.ts'), join(locales, 'en.ts'));
  await writeFile(join(locales, 'es.json'), '{}\n');
  try {
    const emptied = withNotesEs({});
    r.measured.missingBefore = checkReport(emptied).blocking;
    check(r, r.measured.missingBefore !== 0, 'Spanish is missing strings');
    const ctx = s.t.app.ctx({ actor: REVIEWER });
    const done = await translateStrings(s.t.app, emptied, 'es');
    const run = done.run ? await waitForRun(ctx, done.run.id, { every: 250 }) : null;
    r.measured.run = run && { status: run.status, items: run.itemCount, flagged: run.flaggedCount };
    check(r, run?.status === 'done', 'the translation run is done');
    if (run) await publishSet(ctx, run.setId);
    const pulled = await pullStrings(s.t.app, emptied, root, 'es');
    r.measured.pulled = pulled.written.length;
    const es = JSON.parse(await readFile(join(locales, 'es.json'), 'utf8'));
    const after = checkReport(withNotesEs(es));
    r.measured.check = after.lines.at(-1)?.trim();
    check(r, after.blocking === 0, 'ape i18n check passes');
  } finally {
    await rm(join(root, '..', '..'), { recursive: true, force: true });
  }
  return r;
}
