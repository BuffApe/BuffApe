import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { findRoot } from '../../project.ts';
import { allowedValues } from '../check-secrets.ts';
import { readEditConfig } from './config-text.ts';
import { type Finding, scanPackage } from './pack-scan.ts';
import { t } from './share-text.ts';
import { readPackage } from './surfaces.ts';

/** The extension checks' result as the bundle records it; `ape check compatible` gives it. */
export interface CheckReport {
  ok: boolean;
  checks?: unknown;
  problem?: string;
}
type RunChecks = (dir: string, root: string) => Promise<CheckReport>;

const runCompatible: RunChecks = async (dir, root) => {
  try {
    const { compatible } = await import('../compatible.ts');
    const result = await compatible(dir, root);
    return { ok: result.ok, checks: result.checks };
  } catch (error) {
    // The bundle leaves this computer: its folders are named from the product's root.
    const problem = error instanceof Error ? error.message : String(error);
    return { ok: false, problem: problem.replaceAll(root, '.') };
  }
};

const MARKER = '.ape-pack-bundle';

/**
 * Where the bundle goes: `.ape/pack/<key>` in the product, or `--out <folder>`, a path from the
 * product's root that stays inside `.ape/pack/`. Absolute paths and `..` are refused, and so is an
 * existing folder pack did not write: nothing else is ever deleted.
 */
function bundleFolder(root: string, key: string, given?: string): string | { message: string } {
  const base = resolve(root, '.ape', 'pack');
  const refuse = { message: t('share.pack.outside', { out: given ?? '' }) };
  if (
    given !== undefined &&
    (isAbsolute(given) || /^[\\/]|^[a-z]:/i.test(given) || given.split(/[\\/]/).includes('..'))
  )
    return refuse;
  const folder = join(given === undefined ? base : resolve(root, given), key);
  const inside = relative(base, folder);
  if (!inside || inside.startsWith('..') || isAbsolute(inside)) return refuse;
  // Each step from the product down to the bundle is a real folder: a link or junction on the way
  // (`.ape` itself included) could point outside, so it is refused, not followed.
  let at = root;
  for (const part of relative(root, folder).split(sep)) {
    at = join(at, part);
    if (!existsSync(at)) break;
    if (
      lstatSync(at).isSymbolicLink() ||
      realpathSync(at) !== join(realpathSync(root), relative(root, at))
    )
      return refuse;
  }
  if (existsSync(folder) && !existsSync(join(folder, MARKER)))
    return {
      message: t('share.pack.notBundle', { path: relative(root, folder).split(sep).join('/') }),
    };
  return folder;
}

export type PackResult =
  | { ok: false; findings: Finding[]; message?: string }
  | { ok: true; path: string; submission: Submission; checks: CheckReport };

interface Submission {
  package: string;
  version: string;
  key: string;
  catalog: string | null;
  license: string;
  touches: { reads: string[]; hosts: string[]; places: string[]; uploads: string[] } | null;
  screens: string[];
  files: string[];
}

/**
 * `ape extension pack <key>`: a submission bundle for the catalog the product names, written to a
 * local folder (`.ape/pack/<key>/` by default). It holds `package/` (the package's own files),
 * `check-report.json` (the extension checks), `scan.json` (what was looked for and found) and
 * `submission.json` (what it can touch, its licence, its screens). It refuses a package holding a
 * secret, a real-looking email or phone, or the product's own name, listing each. It never
 * publishes, uploads or calls the network: a person submits the folder.
 */
export async function pack(
  key: string,
  options: { out?: string } = {},
  root = findRoot(),
  runChecks: RunChecks = runCompatible,
): Promise<PackResult> {
  const dir = join(root, 'packages', key);
  if (!/^[a-z][a-z0-9]*$/.test(key) || !existsSync(join(dir, 'package.json')))
    return {
      ok: false,
      findings: [],
      message: t('share.pack.missing', { path: `packages/${key}` }),
    };
  const config = await readEditConfig(root);
  const { files: shipped, findings } = await scanPackage(dir, config.name(), allowedValues(root));
  const files = shipped.map(({ file }) => file);
  if (findings.length) return { ok: false, findings };
  const json = readPackage(dir) as {
    name?: string;
    version?: string;
    license?: string;
    exports?: unknown;
  };
  const grant = config.grants[key];
  const exportsOf = (json.exports ?? {}) as Record<string, unknown>;
  const submission: Submission = {
    package: json.name ?? `${key}-extension`,
    version: json.version ?? '0.0.0',
    key,
    catalog: config.catalog().catalog?.url ?? null,
    license: json.license ?? 'UNLICENSED',
    touches: grant
      ? {
          reads: [...(grant.reads ?? [])],
          hosts: [...(grant.hosts ?? [])],
          places: [...(grant.places ?? [])],
          uploads: [...(grant.uploads ?? [])],
        }
      : null,
    screens: files.filter(
      (file) =>
        (('./admin' in exportsOf && file.startsWith('src/admin/')) ||
          ('./app' in exportsOf && file.startsWith('src/app/'))) &&
        /View\.tsx$/.test(file),
    ),
    files,
  };
  const out = bundleFolder(root, key, options.out);
  if (typeof out !== 'string') return { ok: false, findings: [], message: out.message };
  const checks = await runChecks(dir, root);
  // Only a folder pack made (its marker inside) is replaced; the bytes written are those scanned.
  await rm(out, { recursive: true, force: true });
  for (const { file, bytes } of shipped) {
    await mkdir(dirname(join(out, 'package', file)), { recursive: true });
    await writeFile(join(out, 'package', file), bytes);
  }
  await writeFile(join(out, MARKER), '');
  const write = (file: string, value: unknown) =>
    writeFile(join(out, file), `${JSON.stringify(value, null, 2)}\n`);
  await write('submission.json', submission);
  await write('check-report.json', checks);
  await write('scan.json', {
    looked: ['secrets', 'secret files', 'emails', 'phone numbers', 'the product name'],
    findings: [],
  });
  return { ok: true, path: relative(root, out).split(sep).join('/'), submission, checks };
}

const list = (values: readonly string[] | undefined) =>
  values?.length ? values.join(', ') : t('share.pack.none');

export async function packCommand(key: string, options: { out?: string }): Promise<void> {
  const result = await pack(key, options);
  if (!result.ok) {
    if (result.message) console.error(result.message);
    else {
      console.error(t('share.pack.refused', { count: result.findings.length }));
      for (const finding of result.findings) console.error(`  ${finding.message}`);
    }
    process.exitCode = 1;
    return;
  }
  const { submission: s, checks } = result;
  console.log(
    t('share.pack.done', { path: result.path, catalog: s.catalog ?? t('share.pack.noCatalog') }),
  );
  console.log(
    t('share.pack.touches', {
      reads: list(s.touches?.reads),
      hosts: list(s.touches?.hosts),
      places: list(s.touches?.places),
    }),
  );
  console.log(t('share.pack.license', { license: s.license }));
  console.log(t('share.pack.screens', { screens: list(s.screens) }));
  console.log(
    t('share.pack.checks', { state: t(checks.ok ? 'share.pack.passed' : 'share.pack.failed') }),
  );
}
