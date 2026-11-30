import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { type AiDoorProblem, type Composition, packageEntry } from '@buffcore/server';
import { findRoot, loadComposition } from '../project.ts';
import { addedReaches, ownerMap } from './check-boundaries.ts';
import { placesProblems } from './check-places.ts';
import { compatibleChecks, type Subject, t } from './compatible-checks.ts';

export { compatibleChecks, t } from './compatible-checks.ts';

import { catalogPlan } from './compatible-catalog-plan.ts';
import { dataManifest, manifestHashes } from './compatible-data.ts';
import { EXTRACTION_TIMEOUT, type Extraction, extractCandidate } from './compatible-extract.ts';
import { type IntakeRoute, intakeRoutes } from './compatible-intake.ts';
import { productPackages } from './compatible-packages.ts';
import {
  candidateSettings,
  type Host,
  snapshot,
  type TextSnapshot,
} from './compatible-snapshot.ts';
import { compositionFile, repoRootOf } from './inventory-files.ts';
import { printJson } from './json.ts';

export interface CompatibleCheckResult {
  id: string;
  ok: boolean;
  problems: string[];
  notYet?: boolean;
  /** Only when doors ran; keys remain candidate data. */
  doorProblems?: AiDoorProblem[];
}

export interface CompatibleResult {
  ok: boolean;
  complete: boolean;
  extraction?: Extraction;
  skipped?: string[];
  intake?: IntakeRoute[];
  checks: CompatibleCheckResult[];
}
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
async function run(s: Subject): Promise<CompatibleResult> {
  const checks: CompatibleResult['checks'] = [];
  for (const check of compatibleChecks) {
    const found = await check.run(s);
    const notYet = found === 'not yet';
    const structured = !notYet && !Array.isArray(found) ? found : undefined;
    const problems = notYet ? [] : Array.isArray(found) ? found : found.problems;
    checks.push({
      id: check.id,
      ok: !notYet && problems.length === 0,
      problems,
      ...(notYet ? { notYet: true } : {}),
      ...(structured ? { doorProblems: structured.doorProblems } : {}),
    });
  }
  const intake = intakeRoutes(s.manifest);
  return { ...resultOf(checks, s.extraction), ...(intake.length ? { intake } : {}) };
}
const resultOf = (
  checks: CompatibleResult['checks'],
  extraction?: Extraction,
): CompatibleResult => ({
  ok: checks.every((c) => c.problems.length === 0),
  complete: checks.every((c) => !c.notYet),
  checks,
  ...(extraction ? { extraction } : {}),
});
async function context(root?: string): Promise<Host> {
  if (!root) return {};
  const composition = await loadComposition(root);
  const owners = {
    ...(await ownerMap(root)),
    root,
    repo: repoRootOf(root),
    added: addedReaches(repoRootOf(root), root),
  };
  return { composition, owners };
}
interface Prepared {
  dir: string;
  entry?: string;
  key?: string;
  text: TextSnapshot;
  host: Host;
  catalogs: import('./compatible-catalog-plan.ts').CatalogPlan;
  settings?: import('@buffcore/server').ModuleManifest['settings'];
  given?: Readonly<Record<string, unknown>>;
}
async function prepare(dir: string, host: Host, entry?: string, key?: string): Promise<Prepared> {
  const text = await snapshot(dir, host);
  const locales = host.composition?.product.locales ?? ['en', 'es'];
  const source = [...text.files.keys()].some((file) => /\.tsx?$/.test(file));
  const settings = candidateSettings(dir, host, text.packageText, key);
  return {
    dir,
    entry,
    key,
    text,
    host,
    settings: settings.schema,
    given: settings.given,
    catalogs: await catalogPlan(dir, source, text.packageText, text.used, locales),
  };
}
async function extractedRun(
  prepared: Prepared,
  reviewingUploadAsk = false,
): Promise<CompatibleResult> {
  const { dir, entry, key, host, text } = prepared;
  const extracted = entry
    ? await extractCandidate(dir, entry, {
        catalogs: prepared.catalogs,
        key,
        settings: prepared.given,
      })
    : undefined;
  if (!extracted?.data)
    return extractionFailure(
      extracted ? extracted.extraction : { exit: 'failed', code: null, signal: null, sha256: null },
      !entry || Boolean(extracted?.invalidManifest),
    );
  const { data, extraction } = extracted;
  return run({
    dir,
    text,
    ...host,
    manifest: dataManifest(data.manifest, prepared.settings),
    data: data.manifest,
    catalogs: data.catalogs,
    extraction,
    trustedSettings: prepared.settings,
    reviewingUploadAsk,
  });
}
export async function compatible(
  dir: string,
  root?: string,
  reviewingUploadAsk = false,
): Promise<CompatibleResult> {
  dir = resolve(dir);
  JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  let product = root;
  try {
    product ??= findRoot(dir);
  } catch {
    /* standalone package */
  }
  const host = await context(product);
  return extractedRun(await prepare(dir, host, packageEntry(dir)), reviewingUploadAsk);
}
function extractionFailure(extraction: Extraction, invalidManifest = false): CompatibleResult {
  return {
    ok: false,
    complete: false,
    extraction,
    checks: compatibleChecks.map(({ id }) => ({
      id,
      ok: false,
      problems:
        id === 'contract'
          ? [
              invalidManifest
                ? t('compatible.manifest')
                : t(
                    `compatible.extraction.${extraction.exit === 'timeout' ? 'timeout' : 'failed'}`,
                    {
                      seconds: new Intl.NumberFormat(
                        process.env.LANG?.startsWith('es') ? 'es' : 'en',
                      ).format(EXTRACTION_TIMEOUT / 1000),
                    },
                  ),
            ]
          : [],
      ...(id !== 'contract' ? { notYet: true } : {}),
    })),
  };
}
export function compatibilityProblems(result: CompatibleResult): string[] {
  return result.checks.flatMap((c) => c.problems.map((p) => `${c.id}: ${p}`));
}
export async function requireCompatible(
  dir: string,
  root?: string,
  reviewingUploadAsk = false,
): Promise<void> {
  const result = await compatible(dir, root, reviewingUploadAsk);
  if (!result.ok)
    throw new Error(
      t('compatible.refused', { problems: compatibilityProblems(result).join('\n') }),
    );
}
async function composed(root: string): Promise<CompatibleResult> {
  const places = await placesProblems(root);
  const host = await context(root);
  const composition = host.composition as Composition;
  const { packages, skipped } = await productPackages(root, composition);
  const prepared: Prepared[] = [];
  for (const { manifest, dir } of packages) {
    if (!dir) throw new Error(`${manifest.key}: ${t('compatible.empty')}`);
    prepared.push(await prepare(dir, host, compositionFile(root), manifest.key));
  }
  const results: CompatibleResult[] = [];
  for (const candidate of prepared) results.push(await extractedRun(candidate));
  if (!results.length && !skipped.length) throw new Error(t('compatible.empty'));
  const result = combined(
    results,
    packages.map((p) => p.manifest.key),
    skipped,
  );
  result.checks.push({ id: 'places', ok: places.length === 0, problems: places });
  result.ok &&= places.length === 0;
  return result;
}
function combined(
  results: CompatibleResult[],
  keys: string[],
  skipped: string[],
): CompatibleResult {
  const checks =
    results[0]?.checks.map(({ id }) => {
      const parts = results.flatMap((r) => r.checks.filter((c) => c.id === id));
      return {
        id,
        ok: parts.every((p) => p.ok),
        problems: parts.flatMap((p, i) => p.problems.map((line) => `${keys[i]}: ${line}`)),
        ...(parts.some((p) => p.notYet) ? { notYet: true } : {}),
        ...(!parts.some((p) => p.notYet) && parts.some((p) => p.doorProblems !== undefined)
          ? { doorProblems: parts.flatMap((p) => p.doorProblems ?? []) }
          : {}),
      };
    }) ?? [];
  const intake = results.flatMap((r) => r.intake ?? []);
  const extraction =
    results.find((r) => r.extraction?.exit !== 'ok')?.extraction ??
    (results.length
      ? {
          exit: 'ok' as const,
          code: results.length ? 0 : null,
          signal: null,
          sha256:
            results.length === 1
              ? (results[0]?.extraction?.sha256 ?? null)
              : results.length
                ? manifestHashes(results.map((r) => r.extraction?.sha256 ?? null))
                : null,
        }
      : undefined);
  return { ...resultOf(checks, extraction), skipped, ...(intake.length ? { intake } : {}) };
}
export async function checkCompatible(
  dir: string | undefined,
  options: { json?: boolean },
  root?: string,
): Promise<void> {
  const work = () => (dir ? compatible(dir, root) : composed(root ?? findRoot()));
  if (options.json) return printJson(work);
  try {
    const result = await work();
    for (const route of result.intake ?? []) console.log(t('compatible.intake', { ...route }));
    for (const key of result.skipped ?? []) console.log(t('compatible.skipped', { key }));
    for (const c of result.checks)
      console.log(
        `${c.id}: ${t(c.notYet ? 'compatible.notYet' : c.ok ? 'compatible.pass' : 'compatible.fail')}`,
      );
    for (const line of compatibilityProblems(result)) console.error(line);
    process.exitCode = result.ok ? 0 : 1;
  } catch (error) {
    console.error(message(error));
    process.exitCode = 2;
  }
}
