import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ReportDraft } from '@buffcore/contracts/workbench';
import type { Command } from 'commander';
// The report's doors and the browser load on use: listing the commands stays light.
import type { ReportOptions } from '../report/draft.ts';
import { reportKeys, reportT as t } from '../report/words.ts';

/**
 * `ape report draft | send` (C9): the same report as the studio's sheet, through the same two
 * doors. `draft` prints it in full and saves it; `send` sends a saved one. `--without <key>` takes
 * a detail line out (it is never saved or sent). Neither ever asks, so nothing waits on it.
 */

export type ReportRun = ReportOptions & { root?: string; print?: (line: string) => void };

export interface DraftFlags {
  what: string;
  expected?: string;
  kind?: 'broke' | 'confusing' | 'idea';
  turn?: boolean;
  email?: string;
  picture?: string;
  page?: string;
  without?: string[];
}

const LOCAL = ['localhost', '127.0.0.1', '[::1]'];
const local = (url: string) => {
  try {
    return LOCAL.includes(new URL(url).hostname);
  } catch {
    return false;
  }
};

/**
 * A local page of the person's app, pictured by the headless browser `ape` uses for prototypes.
 * Every request it makes must stay on this computer: `route` aborts the others, but it sees only the
 * first URL of a redirect chain, so each request's hops (`redirectedFrom`) and each answer's URL are
 * checked too, and the final URL; any hop elsewhere refuses the picture.
 */
async function pagePicture(url: string): Promise<string> {
  if (!local(url)) throw new Error('page');
  const { launchBrowser } = await import('./prototype/browser.ts');
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    let left = false;
    await page.route('**/*', (route) => {
      if (local(route.request().url())) return route.continue();
      left = true;
      return route.abort();
    });
    page.on('request', (request) => {
      for (let hop: typeof request | null = request; hop; hop = hop.redirectedFrom())
        if (!local(hop.url())) left = true;
    });
    page.on('response', (response) => {
      if (!local(response.url())) left = true;
    });
    const answer = await page.goto(url, { timeout: 20_000 });
    if (left || !answer || !local(page.url())) throw new Error('page');
    return (await page.screenshot({ type: 'png' })).toString('base64');
  } finally {
    await browser.close();
  }
}

const detailName = (key: string) =>
  `report.detail.${key}` in reportKeys ? t(`report.detail.${key}` as never) : key;

/** Prints a draft in full, as it would be sent. */
export function printDraft(draft: ReportDraft, print: (line: string) => void) {
  print(t('report.saved', { id: draft.id, file: draft.file }));
  print('');
  print(t('report.kindLine', { kind: t(`report.kind.${draft.kind}`) }));
  print(t('report.whatLine', { what: draft.what }));
  if (draft.expected) print(t('report.expectedLine', { expected: draft.expected }));
  const size = draft.picture && Math.ceil(Buffer.from(draft.picture, 'base64').length / 1024);
  print(
    t('report.pictureLine', {
      picture: size ? t('report.pictureSized', { size: String(size) }) : t('report.pictureNone'),
    }),
  );
  print('');
  print(t('report.details'));
  for (const { key, value } of draft.details.filter((d) => !d.removed)) {
    const [first = '', ...rest] = value.split('\n');
    // The key is what `--without` takes.
    print(`  ${`${detailName(key)} (${key})`.padEnd(34)}${first}`);
    for (const line of rest) print(`  ${''.padEnd(34)}${line}`);
  }
  if (!draft.details.some((d) => d.key === 'usage')) print(`  ${t('report.usageOff')}`);
  if (draft.install) print(`  ${t('report.installIncluded')}`);
  print('');
  if (!draft.details.some((d) => d.key === 'turn' && !d.removed)) print(t('report.turnOff'));
  print(draft.email ? t('report.emailLine', { email: draft.email }) : t('report.emailNone'));
  print('');
  print(t('report.next', { id: draft.id }));
}

/** The detail keys `--without` takes. */
const DETAIL_KEYS = Object.keys(reportKeys)
  .filter((key) => key.startsWith('report.detail.'))
  .map((key) => key.slice('report.detail.'.length));

/** Refuses a `--without` key that names no detail, listing the ones it takes. */
function unknownKey(without: string[], print: (line: string) => void): boolean {
  const key = without.find((k) => !DETAIL_KEYS.includes(k));
  if (key) print(t('report.withoutUnknown', { key, keys: DETAIL_KEYS.join(', ') }));
  return !!key;
}

export async function reportDraftCommand(flags: DraftFlags, run: ReportRun = {}): Promise<number> {
  const { root = process.cwd(), print = console.log, ...options } = run;
  if (unknownKey(flags.without ?? [], print)) return 1;
  try {
    const { buildDraft } = await import('../report/draft.ts');
    const { discussionsUrl } = await import('../report/send.ts');
    const picture = flags.picture
      ? readFileSync(flags.picture).toString('base64')
      : flags.page
        ? await pagePicture(flags.page)
        : undefined;
    const draft = await buildDraft(
      {
        kind: flags.kind ?? 'broke',
        what: flags.what,
        expected: flags.expected,
        lastTurn: !!flags.turn,
        email: flags.email,
        picture,
        removed: flags.without ?? [],
      },
      root,
      options,
    );
    printDraft(draft, print);
    if (flags.page && draft.picture) {
      // The page's picture, as it goes (rebuilt), beside the draft: the person can open it.
      const file = `.ape/reports/${draft.id}.png`;
      const bytes = Buffer.from(draft.picture, 'base64');
      writeFileSync(join(root, file), bytes);
      print(t('report.pageSaved', { size: String(Math.ceil(bytes.length / 1024)), file }));
    }
    if (draft.kind === 'idea') print(t('report.idea', { url: discussionsUrl() ?? '' }));
    return 0;
  } catch (error) {
    print(t('report.refused', { why: (error as Error).message }));
    return 1;
  }
}

export async function reportSendCommand(
  id: string,
  run: ReportRun = {},
  without: string[] = [],
): Promise<number> {
  const { root = process.cwd(), print = console.log, ...options } = run;
  if (unknownKey(without, print)) return 1;
  try {
    const { removeDetails, sendSaved } = await import('../report/send.ts');
    if (without.length) removeDetails(id, without, root, options);
    const result = await sendSaved(id, root, options);
    if (result.state === 'sent') {
      print(result.number ? t('report.sent', { number: result.number }) : t('report.sentNoNumber'));
      if (result.githubUrl) {
        print(t('report.github'));
        print(result.githubUrl);
      }
      return 0;
    }
    const words =
      result.why === 'off'
        ? 'report.off'
        : result.why === 'refused'
          ? 'report.homeRefused'
          : 'report.waiting';
    print(t(words, { file: result.file }));
    return 1;
  } catch (error) {
    const why = (error as Error).message;
    print(
      why === 'missing'
        ? t('report.missing', { id })
        : why === 'changed'
          ? t('report.changedSince', { id })
          : t('report.refused', { why }),
    );
    return 1;
  }
}

const many = (value: string, all: string[] = []) => [...all, value];

export function addReportCommand(program: Command) {
  const report = program.command('report').description(t('report.help'));
  report
    .command('draft')
    .description(t('report.draft.help'))
    .requiredOption('--what <text>', t('report.what'))
    .option('--expected <text>', t('report.expected'))
    .option('--kind <kind>', t('report.kind'), 'broke')
    .option('--turn', t('report.turn'))
    .option('--email <email>', t('report.email'))
    .option('--picture <file>', t('report.picture'))
    .option('--page <url>', t('report.page'))
    .option('--without <key>', t('report.without'), many)
    .action(async (flags: DraftFlags) => {
      process.exitCode = await reportDraftCommand(flags);
    });
  report
    .command('send')
    .description(t('report.send.help'))
    // Without an id nothing is sent and nothing asks: the person names the draft they read.
    .argument('[id]', t('report.send.help'))
    .option('--without <key>', t('report.without'), many)
    .action(async (id = '', flags: { without?: string[] }) => {
      process.exitCode = await reportSendCommand(
        id.replace(/^.*[\\/]/, '').replace(/\.json$/, ''),
        {},
        flags.without,
      );
    });
}
