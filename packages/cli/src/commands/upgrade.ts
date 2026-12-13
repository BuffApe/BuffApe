import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { join, relative } from 'node:path';
import { createI18n, matchLocale } from '@buffcore/i18n';
import { developmentOnly, loadEnv } from '../project.ts';
import { track } from '../usage.ts';
import { readGrants } from './extension/grants.ts';
import { declaredPlaces, placesMissing } from './extension/places-approval.ts';
import { isLinked, repoRoot } from './link.ts';
import { refuseWhileDev } from './stop.ts';
import { en } from './upgrade.en.ts';
import { es } from './upgrade.es.ts';
import {
  bumpPin,
  compareVersions,
  type Edit,
  featuresOf,
  packageEdits,
  parseVersion,
  pinOf,
  undoEdits,
  writeEdits,
} from './upgrade-files.ts';
import {
  installedChangelog,
  installedCli,
  missingUnistylesPaths,
  notesCrossed,
} from './upgrade-notes.ts';
import { upgradeSkills } from './upgrade-skills.ts';
import {
  NOTES_ONLY,
  openVerifyChanges,
  starterAfterInstall,
  starterEdits,
} from './upgrade-starter.ts';

const messages = createI18n({ catalogs: [{ en, es }] });
export const upgradeT = (key: keyof typeof en, values?: Record<string, number>) =>
  messages.t(
    matchLocale(
      (process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || 'en')
        .replace('_', '-')
        .split('.')[0],
      messages.locales,
    ),
    key,
    values,
  );

/** What `ape upgrade` runs in the product after the files change, apart so tests can stub them. */
export interface UpgradeSteps {
  /** Throws while this checkout's `ape dev` runs: Windows holds its files, and pnpm fails midway. */
  refuseWhileDev(root: string, what: string): void;
  /** Throws when the install fails. */
  install(root: string): void;
  /** After a failed install and the files put back: `node_modules` back in line with the lockfile. */
  restore(root: string): boolean;
  /** The notes as the installed release's own `ape` reads them; null when it can't (before v0.7.3). */
  notes(root: string, from: string, to: string): string | null;
  /** null when the product has no services:up script. */
  servicesUp(root: string): Promise<boolean | null>;
  migrate(root: string): boolean;
  test(root: string): boolean;
}

function turboConcurrency(value: string | undefined): number {
  const setting = value?.trim() ?? '';
  const count = setting.endsWith('%')
    ? (availableParallelism() * Number(setting.slice(0, -1))) / 100
    : Number(setting);
  return Number.isFinite(count) && count > 0 ? Math.max(1, Math.floor(count)) : Infinity;
}

/** Each step runs the product's own commands, so migrations and tests are the new release's (this
 * process holds the old one); the lockfile changes with the versions, so the install isn't frozen. */
function upgradeShellSteps(json = false): UpgradeSteps {
  const run = (root: string, command: string, env?: NodeJS.ProcessEnv) =>
    spawnSync(command, {
      cwd: root,
      env,
      stdio: json ? ['inherit', 2, 'inherit'] : 'inherit',
      shell: true,
    }).status === 0;
  return {
    refuseWhileDev,
    install(root) {
      if (!run(root, 'pnpm install --no-frozen-lockfile')) throw new Error('pnpm install failed');
    },
    restore: (root) => run(root, 'pnpm install --frozen-lockfile'),
    notes(root, from, to) {
      const result = spawnSync(`pnpm exec ape upgrade --to ${to} --notes-from ${from}`, {
        cwd: root,
        env: { ...process.env, [NOTES_ONLY]: '1' },
        shell: true,
        encoding: 'utf8',
      });
      return result.status === 0 && result.stdout ? result.stdout.trim() : null;
    },
    async servicesUp(root) {
      const { scripts } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
      return scripts?.['services:up'] ? run(root, 'pnpm services:up') : null;
    },
    migrate: (root) => run(root, 'pnpm ape migrate'),
    test(root) {
      const file = join(root, 'package.json');
      const script: unknown = existsSync(file)
        ? JSON.parse(readFileSync(file, 'utf8')).scripts?.test
        : undefined;
      if (typeof script !== 'string' || !/^\s*turbo\s+(?:run\s+)?test(?:\s|$)/.test(script)) {
        return run(root, 'pnpm test');
      }
      const limit = Math.min(2, turboConcurrency(process.env.TURBO_CONCURRENCY));
      const env = { ...process.env, TURBO_CONCURRENCY: String(limit) };
      const direct = /^\s*turbo\s+(?:run\s+)?test(?:\s+--concurrency(?:=|\s+)([\d.]+%?))?\s*$/.exec(
        script,
      );
      if (!direct) {
        return run(root, 'pnpm test', /\s--concurrency(?:[=\s]|$)/.test(script) ? undefined : env);
      }
      // Turbo rejects duplicate flags, so replace an inline limit only when it is too high.
      if (direct[1] && turboConcurrency(direct[1]) > limit) {
        return run(
          root,
          `pnpm exec -- turbo run test --concurrency=${limit} -- --maxWorkers=2`,
          env,
        );
      }
      // Keep Turbo's separator so Vitest receives the worker limit.
      return run(root, 'pnpm run test -- --maxWorkers=2', env);
    },
  };
}
export const shellSteps = upgradeShellSteps();

/** What to write: the package.json files and buffcore.config.ts, for a move from `from` to `to`. */
async function plan(root: string, to: string) {
  const configFile = join(root, 'buffcore.config.ts');
  if (!existsSync(configFile))
    throw new Error(`No buffcore.config.ts in ${root}. Run ape upgrade in a product's repository.`);
  const config = await readFile(configFile, 'utf8');
  const from = pinOf(config);
  const { edits, seen } = await packageEdits(root, to);
  // Never lower anything: not the pin, and not a package already ahead of it.
  const newest = [from, ...seen].reduce((a, b) => (compareVersions(a, b) >= 0 ? a : b));
  if (compareVersions(to, newest) < 0)
    throw new Error(
      `ape upgrade only goes up: this product is already on ${newest}, not ${to}. To go back, check out an earlier commit.`,
    );
  const pinned = bumpPin(config, to);
  if (pinned !== config) edits.push({ file: configFile, before: config, after: pinned });
  const versioned = edits.map((edit) => edit.file);
  const starter = await starterEdits(root, edits);
  return { config, from, edits, versioned, starter };
}

/** One line on the files whose BuffCore version changed (the starter's lines say the rest). */
async function whatChanged(root: string, versioned: string[], edits: Edit[], to: string) {
  const files = versioned.map((file) => relative(root, file).replaceAll('\\', '/'));
  const lines = [
    files.length > 0
      ? `Set BuffCore ${to} in ${files.join(', ')}.`
      : edits.length > 0
        ? `Already on BuffCore ${to}.`
        : `Already on BuffCore ${to}: no file needed a change.`,
  ];
  if (await isLinked(root))
    lines.push(
      'Kept the links to the sibling BuffCore (ape link). Commit with APE_ALLOW_LINKED=1 until BuffCore is published; after that, run ape unlink first.',
    );
  return lines.join('\n');
}

/** The upgrade notes crossed, read with this CLI's reader from the installed CLI's changelog. */
function notesText(root: string, config: string, from: string, to: string): string {
  const changelog = installedChangelog(root);
  const notes = changelog
    ? notesCrossed(changelog, from, to, featuresOf(config))
    : `No CHANGELOG.md came with the installed @buffcore/cli. Read BuffCore's, from v${from} to v${to}.`;
  return missingUnistylesPaths(root) ? `${notes}\n${upgradeT('upgrade.unistylesPaths')}` : notes;
}

/** Start the product's services when it has them, then migrate and test the installed release. */
async function migrateAndTest(root: string, steps: UpgradeSteps): Promise<boolean> {
  const services = await steps.servicesUp(root);
  if (services === false) {
    console.error(
      'Stopped: pnpm services:up failed. Start the services it starts, then run pnpm services:up, pnpm ape migrate and pnpm test.',
    );
    return false;
  }
  if (!steps.migrate(root)) {
    console.error(
      `Stopped: pnpm ape migrate failed. Fix it (is the database up?${services ? ' pnpm services:up' : ''}), then run pnpm ape migrate and pnpm test.`,
    );
    return false;
  }
  if (!steps.test(root)) {
    console.error(
      'The tests fail. The notes above usually say why. Fix them, then run pnpm verify.',
    );
    return false;
  }
  return true;
}

async function recheckPlaces(root: string) {
  try {
    const grants = await readGrants(root);
    const waiting = placesMissing(root, grants).length;
    return { approved: declaredPlaces(grants).length - waiting, waiting };
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * Moves the product at `root` to BuffCore release `target`: sets the version in every
 * `@buffcore/*` range and in the pin, installs, replaces BuffCore's skills with the release's,
 * prints the upgrade notes crossed for the features that are on, migrates and runs the tests.
 * Refused while `ape dev` runs. A failed install puts the files and the lockfile back and
 * reinstalls from them; after the install, the upgrade stands and a failing step is reported to
 * fix. True when every step passed.
 */
export async function runUpgrade(root: string, target: string, steps: UpgradeSteps, json = false) {
  const to = parseVersion(target);
  const log = json ? console.error : console.log;
  steps.refuseWhileDev(root, `upgrade --to ${to}`);
  const { config, from, edits, versioned, starter } = await plan(root, to);
  // The install rewrites the lockfile, so it goes back with the files.
  const lockfile = join(root, 'pnpm-lock.yaml');
  const lock = existsSync(lockfile) ? await readFile(lockfile, 'utf8') : null;
  await writeEdits(edits);
  try {
    steps.install(root);
  } catch (error) {
    await undoEdits(edits);
    if (lock !== null) await writeFile(lockfile, lock);
    const why = error instanceof Error ? error.message : String(error);
    console.error(`${why}. The files are back as they were; now pnpm install --frozen-lockfile.`);
    throw new Error(
      steps.restore(root)
        ? `${why}. Nothing was changed: the files are back as they were, and pnpm install --frozen-lockfile put node_modules back in line with them.`
        : `${why}. The files are back as they were, but pnpm install --frozen-lockfile failed too: run it yourself before anything else (pnpm stop needs it).`,
    );
  }
  log(upgradeT('upgrade.expectedNotices'));
  log(await whatChanged(root, versioned, edits, to));
  for (const line of starter) log(line);
  log(await upgradeSkills(root, installedCli(root)));
  // The installed release reads its own notes: this CLI's reader may not know its headings.
  const notes = steps.notes(root, from, to) ?? notesText(root, config, from, to);
  log(`\n${notes}\n`);
  const open = await openVerifyChanges(root);
  if (open) log(`${open}\n`);
  const places = await recheckPlaces(root);
  const message = places?.waiting ? upgradeT('upgrade.placesStopped') : undefined;
  if (places && (places.waiting || places.approved))
    log(upgradeT(places.waiting ? 'upgrade.placesWaiting' : 'upgrade.placesChecked', places));
  if (message) log(message);
  const ok = places?.waiting === 0 && (await migrateAndTest(root, steps));
  track('upgrade_finished', { from, to, ok });
  if (json) console.log(JSON.stringify({ ok, from, to, places, message }));
  else if (ok)
    log(
      `Upgraded from ${from} to ${to}: migrated, and the tests pass.\nNext: work through the notes above, run pnpm verify, and say what changed in the pull request (read .claude/skills/ape-upgrade/SKILL.md).`,
    );
  return ok;
}

/**
 * `ape upgrade --to <version>` (development only). `--notes-from <version>` is what an older `ape
 * upgrade` runs after installing this release: it updates the unedited starter files, prints the
 * notes crossed from that release and lists open change files whose doneWhen says pnpm verify;
 * only the notes when this release's own `ape upgrade` asks (`NOTES_ONLY`), having done the rest.
 */
export async function upgrade(options: {
  to: string;
  notesFrom?: string;
  json?: boolean;
}): Promise<void> {
  const root = repoRoot();
  if (options.notesFrom) {
    const config = await readFile(join(root, 'buffcore.config.ts'), 'utf8');
    const [from, to] = [parseVersion(options.notesFrom), parseVersion(options.to)];
    const notes = notesText(root, config, from, to);
    if (process.env[NOTES_ONLY]) return void console.log(notes);
    const { lines, open } = await starterAfterInstall(root);
    const parts = [...(lines.length ? [lines.join('\n')] : []), notes, ...(open ? [open] : [])];
    console.log(parts.join('\n\n'));
    return;
  }
  developmentOnly(loadEnv(root), 'upgrade');
  if (!(await runUpgrade(root, options.to, upgradeShellSteps(options.json), options.json)))
    process.exitCode = 1;
}
