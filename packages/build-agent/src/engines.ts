// The engines: how a job's source becomes an iOS build on this Mac. Each step is a program and its
// arguments; a parameter is at most one argument, so none can run anything else.
import { existsSync } from 'node:fs';
import { readdir, rename } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { Engine, JobParams } from './params.ts';

/** Runs one named step in a folder, its output to the log (or answered, with `capture`). */
export type Run = (step: string, argv: string[], cwd: string, capture?: boolean) => Promise<string>;

export interface Build {
  run: Run;
  params: JobParams;
  /** The unpacked archive, and the app's folder in it. */
  root: string;
  app: string;
  /** Where the build's files go, Xcode's derived data, and scratch space. */
  out: string;
  derived: string;
  scratch: string;
}

/** What an engine made: the file in `out`, and the Info.plist to read its version from. */
export interface Made {
  file: string;
  plist: string;
}

/** A step that exited with a code other than 0. */
export class StepFailed extends Error {
  readonly code: number | null;
  constructor(step: string, code: number | null) {
    super(`${step} failed with exit code ${code}.`);
    this.code = code;
  }
}

/** The package manager each lockfile names, installing exactly what it locks. */
const INSTALLS: [string, string[]][] = [
  ['pnpm-lock.yaml', ['pnpm', 'install', '--frozen-lockfile']],
  ['yarn.lock', ['yarn', 'install', '--frozen-lockfile']],
  ['package-lock.json', ['npm', 'ci']],
];

/** Installs the packages where the app's nearest lockfile is (a monorepo's root, or the app). */
export async function install(b: Build): Promise<void> {
  for (let dir = b.app; ; dir = dirname(dir)) {
    const found = INSTALLS.find(([file]) => existsSync(join(dir, file)));
    if (found) return void (await b.run('install', found[1], dir));
    if (dir === b.root || dirname(dir) === dir)
      throw new Error(
        'No lockfile (pnpm-lock.yaml, yarn.lock or package-lock.json) in the archive.',
      );
  }
}

/** The first entry in a folder with this ending, or an error naming the folder. */
async function only(folder: string, ending: string): Promise<string> {
  const found = (await readdir(folder).catch(() => [])).find((name) => name.endsWith(ending));
  if (!found) throw new Error(`No ${ending} in ${folder}.`);
  return found;
}

/**
 * The simulator engine: Expo's prebuild (unless the app has its own ios/ folder), CocoaPods, then
 * a Release build for any Mac's simulator, unsigned, zipped. Its JavaScript is bundled in.
 */
export async function simulator(b: Build): Promise<Made> {
  await install(b);
  const ios = join(b.app, 'ios');
  if (!existsSync(ios))
    await b.run('prebuild', ['expo', 'prebuild', '--platform', 'ios', '--no-install'], b.app);
  // A stale CocoaPods index can't see new pods.
  await b.run('pods', ['pod', 'install', '--repo-update'], ios);
  const scheme = basename(await only(ios, '.xcworkspace'), '.xcworkspace');
  if (b.params.buildNumber) {
    const set = `Set :CFBundleVersion ${b.params.buildNumber}`;
    await b.run(
      'build number',
      ['/usr/libexec/PlistBuddy', '-c', set, join(ios, scheme, 'Info.plist')],
      ios,
    );
  }
  await b.run(
    'xcodebuild',
    [
      'xcodebuild',
      ...['-workspace', `${scheme}.xcworkspace`, '-scheme', scheme, '-configuration', 'Release'],
      ...['-sdk', 'iphonesimulator', '-destination', 'generic/platform=iOS Simulator'],
      // -quiet: only warnings and errors, so the log stays readable and its errors stand out.
      ...['-derivedDataPath', b.derived, '-quiet', 'CODE_SIGNING_ALLOWED=NO', 'build'],
    ],
    ios,
  );
  const products = join(b.derived, 'Build', 'Products', 'Release-iphonesimulator');
  const app = await only(products, '.app');
  const file = `${app}.zip`;
  const zip = [
    'ditto',
    '-c',
    '-k',
    '--sequesterRsrc',
    '--keepParent',
    join(products, app),
    join(b.out, file),
  ];
  await b.run('zip', zip, b.out);
  return { file, plist: join(products, app, 'Info.plist') };
}

/**
 * The eas-local engine: `eas build --local` on this Mac, signed with the credentials Expo holds for
 * the project (the Mac's `eas login`, or an `EXPO_TOKEN` secret), using no Expo build quota.
 */
export async function easLocal(b: Build): Promise<Made> {
  await install(b);
  const ipa = join(b.out, 'app.ipa');
  const profile = b.params.profile ? ['--profile', b.params.profile] : [];
  const eas = [
    'eas',
    'build',
    '--platform',
    'ios',
    '--local',
    '--non-interactive',
    '--output',
    ipa,
  ];
  await b.run('eas build', [...eas, ...profile], b.app);
  await b.run(
    'unzip',
    ['unzip', '-q', '-o', ipa, 'Payload/*.app/Info.plist', '-d', b.scratch],
    b.out,
  );
  const app = await only(join(b.scratch, 'Payload'), '.app');
  const file = `${basename(app, '.app')}.ipa`;
  await rename(ipa, join(b.out, file));
  return { file, plist: join(b.scratch, 'Payload', app, 'Info.plist') };
}

export const ENGINE: Record<Engine, (b: Build) => Promise<Made>> = {
  'eas-local': easLocal,
  simulator,
};

/** The version and build number in a built app's Info.plist (binary or XML). */
export async function versionOf(b: Build, plist: string) {
  const read = async (key: string) =>
    (await b.run(key, ['plutil', '-extract', key, 'raw', '-o', '-', plist], b.out, true)).trim();
  return {
    version: await read('CFBundleShortVersionString'),
    buildNumber: await read('CFBundleVersion'),
  };
}
