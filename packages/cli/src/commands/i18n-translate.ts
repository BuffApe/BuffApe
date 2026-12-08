import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  CONSOLE_LANGUAGES,
  checkStrings,
  fileCode,
  languageName,
  SOURCE_LOCALE,
  shownCode,
} from '@buffcore/i18n';
import {
  approvedStrings,
  type CatalogTranslation,
  itemKeys,
  runNow,
  translateCatalog,
} from '@buffcore/modules/generation';
import type { App, Composition, Ctx } from '@buffcore/server';
import { developmentOnly, findRoot, loadComposition, loadEnv, openApp } from '../project.ts';
import {
  englishFiles,
  fileOfKey,
  localeFileFor,
  readCatalog,
  readLanguage,
  writeCatalog,
} from './catalog-files.ts';
import { mergedCatalogs } from './i18n.ts';

/**
 * `ape i18n translate` and `pull` (development only, need `generation`): AI drafts a language's
 * missing strings through a translation run, a person approves the set, and pull writes only the
 * approved strings into the catalog files.
 */

/** Who drafts and pulls strings: the command, recorded as an agent. Approving stays a review. */
export const TRANSLATOR = { kind: 'agent', id: 'ape-i18n' } as const;

/** Where catalog files are: the product, and BuffCore's packages when run in its repository. */
const catalogDirs = (root: string) => [root, join(root, '..', '..', 'packages')];

/**
 * The file code to translate into: a language the product offers or one the console and studio
 * speak, besides English. `zh-CN` and `pt-BR` are the `zh` and `pt` base files.
 */
function offered(composition: Composition, locale: string): string {
  const code = fileCode(locale);
  const known = [...new Set([...composition.product.locales, ...CONSOLE_LANGUAGES].map(fileCode))];
  if (code === SOURCE_LOCALE || !known.includes(code)) {
    const others = known.filter((l) => l !== SOURCE_LOCALE).map(shownCode);
    throw new Error(`Translate into one of these languages besides English: ${others.join(', ')}`);
  }
  return code;
}

/**
 * Start drafting a language's missing strings (and those whose English changed since): the
 * English catalogs as `catalog` items, and a translation run of the rest, whose set goes to review.
 */
export async function translateStrings(
  app: App,
  composition: Composition,
  asked: string,
  root?: string,
): Promise<CatalogTranslation> {
  const locale = offered(composition, asked);
  const merged = mergedCatalogs(composition);
  const missing = checkStrings(merged, [locale])
    .problems.filter((p) => p.kind === 'missing')
    .map((p) => p.key);
  const english = { ...merged[SOURCE_LOCALE] };
  if (root) await addFileStrings(root, locale, english, missing);
  return translateCatalog(app.ctx({ actor: TRANSLATOR }), {
    locale,
    english,
    missing,
    title: `Strings in ${languageName(locale)}`,
  });
}

/**
 * The screens' strings too (the console's and the studio's, in BuffCore's repository): each
 * English file's keys the composition lacks, with the missing ones in this language.
 */
export async function addFileStrings(
  root: string,
  locale: string,
  english: Record<string, string>,
  missing: string[],
): Promise<void> {
  for (const [file, keys] of await englishFiles(catalogDirs(root))) {
    const fresh = [...keys].filter((key) => !(key in english));
    if (!fresh.length) continue;
    const loaded = await import(pathToFileURL(file).href);
    const messages = (loaded.default ?? loaded.en ?? {}) as Record<string, string>;
    const translated = await readLanguage(file, locale);
    for (const key of fresh) {
      if (typeof messages[key] !== 'string') continue;
      english[key] = messages[key];
      if (!(key in translated)) missing.push(key);
    }
  }
}

/** Wait for a run to end, asking every second; say once if the worker seems not to be running. */
export async function waitForRun(
  ctx: Ctx,
  runId: string,
  { every = 1000, hintAfter = 15_000, limit = 600_000 } = {},
) {
  const started = Date.now();
  let hinted = false;
  for (;;) {
    const run = await runNow(ctx, runId);
    if (run.status !== 'queued' && run.status !== 'running') return run;
    const waited = Date.now() - started;
    if (waited > limit) throw new Error(`Run ${run.displayId} is still ${run.status}.`);
    if (run.status === 'queued' && waited > hintAfter && !hinted) {
      console.log('Still queued: the worker runs it. Is it running? (ape dev starts it)');
      hinted = true;
    }
    await new Promise((resolve) => setTimeout(resolve, every));
  }
}

/** What `pullStrings` did, by message key, and the files it wrote. */
export interface Pulled {
  written: string[];
  /** Strings a person wrote by hand in the file: never replaced. */
  kept: string[];
  /** Approved strings no English catalog file here defines (e.g. BuffCore's, in a product). */
  unplaced: string[];
  files: string[];
}

/**
 * Write a language's approved strings into the catalog files. A string the file lacks, or whose
 * text there was approved earlier (pulled before, untouched since), is written; any other text
 * there is a person's, and stays.
 */
export async function pullStrings(
  app: App,
  composition: Composition,
  root: string,
  asked: string,
): Promise<Pulled> {
  const locale = offered(composition, asked);
  const files = await englishFiles(catalogDirs(root));
  const sources = Object.keys(mergedCatalogs(composition)[SOURCE_LOCALE] ?? {});
  const { keys } = itemKeys([
    ...new Set([...sources, ...[...files.values()].flatMap((k) => [...k])]),
  ]);
  const owners = fileOfKey(files);
  const pulled: Pulled = { written: [], kept: [], unplaced: [], files: [] };
  const catalogs = new Map<string, Record<string, string>>();
  const orders = new Map<string, Set<string>>();
  for (const approved of await approvedStrings(app.ctx({ actor: TRANSLATOR }), locale)) {
    const key = keys.get(approved.key);
    if (!key) continue; // no longer in English
    const english = owners.get(key);
    if (!english) {
      pulled.unplaced.push(key);
      continue;
    }
    const file = localeFileFor(english, locale);
    const catalog = catalogs.get(file) ?? (await readCatalog(file));
    catalogs.set(file, catalog);
    orders.set(file, files.get(english) ?? new Set());
    const now = catalog[key];
    if (now === approved.text) continue;
    if (now !== undefined && !approved.earlier.includes(now)) {
      pulled.kept.push(key);
      continue;
    }
    catalog[key] = approved.text;
    pulled.written.push(key);
    if (!pulled.files.includes(file)) pulled.files.push(file);
  }
  for (const file of pulled.files)
    await writeCatalog(file, catalogs.get(file) ?? {}, orders.get(file));
  return pulled;
}

/** Open the product in development, run `work`, close it. */
async function inDevelopment(
  command: string,
  work: (app: App, composition: Composition, root: string) => Promise<void>,
): Promise<void> {
  const root = findRoot();
  developmentOnly(loadEnv(root), command);
  const composition = await loadComposition(root);
  const app = await openApp(root);
  try {
    await work(app, composition, root);
  } finally {
    await app.close();
  }
}

const listed = (what: string, keys: string[]) =>
  keys.length ? [`${what} (${keys.length}):\n  ${keys.join('\n  ')}`] : [];

/**
 * `ape i18n translate <locale>`: drafts the missing and changed strings, waits while the
 * worker's run checks them, and says where the set waits.
 */
export async function i18nTranslate(locale: string): Promise<void> {
  await inDevelopment('i18n translate', async (app, composition, root) => {
    const done = await translateStrings(app, composition, locale, root);
    const lines = [
      ...listed('Waiting for review already', done.waiting),
      ...listed('Approved, waiting for ape i18n pull', done.approved),
      ...listed("Not drafted (the key can't be an item key)", done.unfit),
    ];
    for (const line of lines) console.log(line);
    if (!done.run) {
      console.log(`Nothing to draft in ${locale}.`);
      return;
    }
    console.log(`Drafting strings in ${locale}: run ${done.run.displayId}…`);
    const run = await waitForRun(app.ctx({ actor: TRANSLATOR }), done.run.id);
    if (run.status !== 'done') {
      console.log(`Run ${run.displayId} ${run.status}${run.error ? `: ${run.error}` : ''}.`);
      process.exitCode = 1;
      return;
    }
    console.log(
      `"${run.setTitle}" waits for review: ${run.itemCount} string(s), ${run.flaggedCount} flagged. Approve it (ape review), then ape i18n pull ${locale}.`,
    );
  });
}

/** `ape i18n pull <locale>`: the approved strings into the catalog files. */
export async function i18nPull(locale: string): Promise<void> {
  await inDevelopment('i18n pull', async (app, composition, root) => {
    const pulled = await pullStrings(app, composition, root, locale);
    const lines = [
      ...listed('Kept (written by hand in the file)', pulled.kept),
      ...listed('Not placed (no English catalog file here defines it)', pulled.unplaced),
      ...listed('Wrote', pulled.files),
    ];
    for (const line of lines) console.log(line);
    console.log(`${pulled.written.length} approved string(s) pulled into ${locale}.`);
  });
}
