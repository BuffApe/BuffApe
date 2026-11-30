import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { createI18n } from '@buffcore/i18n';
import { t as compatibleText, requireCompatible } from '../compatible.ts';
import { repoRoot } from '../link.ts';
import { type Catalog, CatalogRefused, installedProblem } from './catalog.ts';
import { en } from './preflight.en.ts';
import es from './preflight.es.json' with { type: 'json' };
import { installedAt, installedRelease, readPackage } from './surfaces.ts';

const t = createI18n({ catalogs: [{ en, es }] }).forLocale(
  process.env.LANG?.startsWith('es') ? 'es' : 'en',
);

/** An operational failure, distinct from a package that ran the suite and failed it. */
class CompatibilityUnavailable extends Error {
  readonly exitCode = 2;
}

/** Capture child stderr so the CLI prints one explanation, without the command's stack/output. */
function inspect(tool: 'npm' | 'tar', args: string[], cwd: string, name: string): string {
  try {
    const cmd = tool === 'npm' && process.platform === 'win32';
    const options = {
      cwd,
      encoding: 'utf8' as const,
      stdio: 'pipe' as const,
      windowsHide: true,
      // Keep the command's quoted paths intact when Node launches cmd.exe.
      windowsVerbatimArguments: cmd,
    };
    return execFileSync(
      cmd ? (process.env.ComSpec ?? 'cmd.exe') : tool,
      cmd ? ['/d', '/s', '/c', `npm ${args.map((arg) => `"${arg}"`).join(' ')}`] : args,
      options,
    );
  } catch {
    throw new CompatibilityUnavailable(
      compatibleText('compatible.unavailable', { package: name, tool }),
    );
  }
}

/** Catalog releases still have their packed bytes checked before any code loads. */
function checkPacked(catalog: Catalog, name: string, version: string, tarball: string) {
  const integrity = `sha512-${createHash('sha512').update(readFileSync(tarball)).digest('base64')}`;
  const license = catalog.extensions[name]?.versions[version]?.license;
  const problem = installedProblem(catalog, { name, version, integrity, license });
  if (problem) throw new CatalogRefused(problem);
}

/** Inspect a packed release without installing it or running its lifecycle scripts. */
export async function preflight(
  want: { name: string; dir?: string; version?: string },
  api: string,
  root: string,
  spec: string,
  catalog?: Catalog,
) {
  if (!catalog && !want.dir && want.name.startsWith('@buffcore/')) {
    const release = installedRelease(api);
    if (release && spec === `${want.name}@${release}`) {
      console.log(t('preflight.checked', { package: spec }));
      return;
    }
  }
  const dir = want.dir ?? installedAt(want.name, api);
  const version = dir && readPackage(dir).version;
  if (dir && !catalog && (!want.version || want.version === version))
    return requireCompatible(dir, root, true);
  // No shell metacharacters: npm.cmd needs the shell on Windows.
  if (!/^(@[a-z0-9._-]+\/)?[a-z0-9._-]+@[0-9][a-zA-Z0-9.+-]*$/.test(spec))
    throw new Error(compatibleText('compatible.exact', { spec }));
  const stage = mkdtempSync(join(api, '.ape-compatible-'));
  try {
    const packed = JSON.parse(
      inspect(
        'npm',
        ['pack', spec, '--ignore-scripts', '--json', '--pack-destination', stage],
        repoRoot(root),
        want.name,
      ),
    ) as { filename: string }[];
    const filename = basename(packed[0]?.filename ?? '');
    const tarball = join(stage, filename);
    if (catalog) checkPacked(catalog, want.name, want.version ?? '', tarball);
    inspect('tar', ['-xf', filename, '-C', '.'], stage, want.name);
    await requireCompatible(join(stage, 'package'), root, true);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}
