// The product's system packages (`server.systemPackages` in buffcore.config.ts): checked here,
// installed in the image's last stage as root before it drops to the API's user, and their
// installed versions read back from the built image so the build and the deploy record them.
import { spawnSync } from 'node:child_process';
import { type ProductConfig, SYSTEM_PACKAGE, serverProblems } from '@buffcore/config';
import { t } from '../build/server-text.ts';

/** Runs `docker` with these arguments, no shell, and answers its output; tests stand in for it. */
export type PackageReader = (args: string[]) => string | Promise<string>;

/** The list, refused with a plain sentence when a name isn't a Debian package name. */
export function systemPackagesOf(product: Pick<ProductConfig, 'server'>): string[] {
  const problems = serverProblems(product.server);
  if (problems.length)
    throw new Error(t('build.server.packages', { problems: problems.join('; ') }));
  return [...(product.server?.systemPackages ?? [])];
}

/** The image label that names the list, so a deploy that only has the image can read it. */
export const PACKAGES_LABEL = 'ape.system-packages';

/**
 * The Dockerfile's lines that install them, or nothing for none (the image stays byte-identical).
 * Each name is checked again here: nothing reaches the shell line unchecked. apt-get takes a name
 * that matches no package as a pattern, so each is then checked as installed by its exact name.
 */
export function systemPackageLines(names: readonly string[] = []): string {
  if (!names.length) return '';
  systemPackagesOf({ server: { systemPackages: names } });
  return `# The product's system packages (server.systemPackages in buffcore.config.ts), installed as
# root before the image drops to the API's user. One that can't be installed fails the build, as
# does one not installed by its exact name.
RUN apt-get update \\
 && apt-get install -y --no-install-recommends ${names.join(' ')} \\
 && for p in ${names.join(' ')}; do \\
      [ "$(dpkg-query -W -f='\${db:Status-Status}' "$p" 2>/dev/null)" = installed ] \\
      || { echo "ape: the system package $p is not installed by that exact name" >&2; exit 1; }; \\
    done \\
 && rm -rf /var/lib/apt/lists/*
`;
}

/** The label's part for the list (` ape.system-packages="a b"`), nothing for none. */
export const packagesLabel = (names: readonly string[] = []) =>
  names.length ? ` ${PACKAGES_LABEL}="${names.join(' ')}"` : '';

/** The sentence added to a failed build when the image installs system packages. */
export const packagesFailed = (names: readonly string[]) =>
  t('build.server.packagesFailed', { names: names.join(', ') });

/** dpkg-query's format (its own fields; a real tab and newline): `name<TAB>version` per line. */
// biome-ignore lint/suspicious/noTemplateCurlyInString: dpkg-query's placeholders, passed as is.
export const FORMAT = '-f=${Package}\t${Version}\n';

/** Docker's answer, or an error carrying its own last line (Docker down, no such image). */
const readDocker: PackageReader = (args) => {
  const run = spawnSync('docker', args, { encoding: 'utf8', timeout: 120_000 });
  if (run.status === 0) return run.stdout;
  const said = `${run.stderr ?? ''}`.trim().split('\n').pop();
  throw new Error(said || run.error?.message || `docker exited with ${run.status}`);
};

/**
 * Each listed package's installed version in the built image, as `dpkg-query -W` reads it
 * (never pulled, without network, as the image's own user). None listed, no Docker call and `{}`.
 */
export async function packageVersions(
  image: string,
  names: readonly string[],
  platform?: string,
  read: PackageReader = readDocker,
): Promise<Record<string, string>> {
  if (!names.length) return {};
  const args = ['run', '--rm', '--pull=never', '--network', 'none'];
  if (platform) args.push('--platform', platform);
  args.push('--entrypoint', 'dpkg-query', image, '-W', FORMAT, ...names);
  let out: string;
  try {
    out = await read(args);
  } catch (error) {
    const cause = error instanceof Error ? error.message : String(error);
    throw new Error(t('build.server.versionsRun', { image, cause }));
  }
  const found = new Map(
    out
      .split('\n')
      .map((line) => line.trim().split('\t'))
      .filter((pair): pair is [string, string] => pair.length === 2 && Boolean(pair[1])),
  );
  const versions: Record<string, string> = {};
  for (const name of names) {
    const version = found.get(name);
    if (!version) throw new Error(t('build.server.versionsMissing', { image, name }));
    versions[name] = version;
  }
  return versions;
}

/**
 * The versions in an image that only the image says what it holds (`ape deploy --local`): the
 * list from its label, checked again, then `packageVersions`. No label, `{}`.
 */
export async function imagePackages(
  image: string,
  read: PackageReader = readDocker,
): Promise<Record<string, string>> {
  const format = `{{index .Config.Labels "${PACKAGES_LABEL}"}}`;
  let label: string;
  try {
    label = `${await read(['image', 'inspect', '--format', format, image])}`.trim();
  } catch (error) {
    const cause = error instanceof Error ? error.message : String(error);
    throw new Error(t('build.server.versionsRun', { image, cause }));
  }
  const names = label && label !== '<no value>' ? label.split(/\s+/) : [];
  const bad = names.find((name) => !SYSTEM_PACKAGE.test(name));
  if (bad !== undefined) throw new Error(t('build.server.label', { image, name: bad }));
  return packageVersions(image, names, undefined, read);
}
