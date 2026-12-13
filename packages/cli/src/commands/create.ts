import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Command } from 'commander';
import { bundledPath, isProductSkill, runningCli } from '../bundled.ts';
import { communityHome, projectName, repositoryUrl } from '../community-home.ts';
import { finishedAfter } from '../usage-events.ts';
import { BUFFCORE_RELEASE } from '../version.ts';
import { communityT } from './community.ts';
import {
  CreateRefused,
  type PortCheck,
  portFree,
  portText,
  productPorts,
  selectBlock,
} from './create-block.ts';
import {
  createAgents,
  nextCommands,
  nextSteps,
  t,
  wireExtension,
  wireStandalone,
} from './create-steps.ts';
import { writeTemplates } from './create-template.ts';
import { listedPlatforms, parsePlatforms, setPlatformsText } from './platforms-list.ts';
import { machineClaims, type PortClaims } from './port-claims.ts';
import { writeSkillsList } from './skills-list.ts';
import { mirrorSkills } from './upgrade-skills.ts';
import { askUsageInTerminal } from './usage-terminal-ask.ts';

export { nextSteps } from './create-steps.ts';

const here = dirname(fileURLToPath(import.meta.url));

interface CreateOptions {
  cwd?: string;
  here?: boolean;
  block?: string;
  example?: boolean;
  extension?: boolean;
  standalone?: boolean;
  json?: boolean;
  /** A comma list that includes web; every platform when left out. */
  platforms?: string;
}

/** --here alone permits existing files; every other refusal happens before writing. */
function inputs(name: string, options: CreateOptions) {
  if (options.standalone && options.example) throw new CreateRefused(t('create.standaloneExample'));
  if (options.extension) {
    if (!/^[a-z][a-z0-9]*$/.test(name)) throw new CreateRefused(t('create.extensionName'));
  } else if (!/^[a-z][a-z0-9-]{1,38}$/.test(name)) throw new CreateRefused(t('create.name'));
  if (options.block !== undefined && !/^(?:[1-5]\d|6[0-4])$/.test(options.block))
    throw new CreateRefused(t('create.block'));
  const target = resolve(options.cwd ?? process.cwd(), options.here ? '.' : name);
  if (!options.here && existsSync(target))
    throw new CreateRefused(t('create.exists', { path: target }));
  if (options.extension && existsSync(join(target, 'buffcore.config.ts')))
    throw new CreateRefused(t('create.extensionExists'));
  const skills = bundledPath(runningCli(here), 'skills');
  if (!skills) throw new Error(t('create.skills'));
  const platforms = parsePlatforms(options.platforms ?? 'web,ios,android');
  return { target, skills, platforms };
}

async function writeSkills(target: string, skills: string, written: string[]) {
  for (const skill of await readdir(skills)) {
    const dest = join(target, '.claude', 'skills', skill);
    if (isProductSkill(skill) && !existsSync(dest)) {
      await cp(join(skills, skill), dest, { recursive: true });
      written.push(relative(target, join(dest, 'SKILL.md')));
    }
  }
  for (const skill of await mirrorSkills(target))
    written.push(relative(target, join(target, '.agents', 'skills', skill, 'SKILL.md')));
  return writeSkillsList(target);
}

/** Only the ignored .env gets generated secrets; never replace an existing one. */
async function writeSecrets(target: string) {
  const env = join(target, '.env');
  if (existsSync(env)) return;
  const text = (await readFile(join(target, '.env.example'), 'utf8'))
    .replace(/^APE_AUTH_SECRET=.*$/m, `APE_AUTH_SECRET=${randomBytes(36).toString('base64url')}`)
    .replace(
      /^APE_ENCRYPTION_KEY=.*$/m,
      `APE_ENCRYPTION_KEY=${randomBytes(32).toString('base64')}`,
    );
  await writeFile(env, text);
}

export async function copyProject(
  name: string,
  options: CreateOptions,
  check: PortCheck,
  claims?: PortClaims,
) {
  const { target, skills, platforms } = inputs(name, options);
  const block = await selectBlock(options.block, check, claims?.claimed(target));
  const copied = await writeTemplates(
    target,
    {
      name,
      appId: name.replaceAll('-', ''),
      block,
      studioAddress: t('create.studioAddress', { port: portText(productPorts(block).studio) }),
      buffcore: BUFFCORE_RELEASE,
    },
    Boolean(options.example),
  );
  // The template lists all three; a shorter list is written over it (an existing config is kept).
  const made = copied.written.includes('buffcore.config.ts');
  if (made) await setPlatformsText(target, platforms);
  // An existing config stays as it is, and the result says what it really lists.
  const listedNow = made ? platforms : await listedPlatforms(target).catch(() => platforms);
  if (options.extension) {
    const pkg = join(target, 'packages', name);
    const extension = await writeTemplates(
      pkg,
      { name, key: name, Key: name[0]?.toUpperCase() + name.slice(1), buffcore: BUFFCORE_RELEASE },
      false,
      [join(here, '..', '..', 'templates', 'extension')],
    );
    copied.written.push(...extension.written.map((file) => relative(target, join(pkg, file))));
    await wireExtension(target, name);
    if (options.standalone) await wireStandalone(target, name);
  }
  const listed = await writeSkills(target, skills, copied.written);
  const fromCheckout = import.meta.url.endsWith('.ts');
  const npmrc = fromCheckout ? null : registryLine(buffcoreRegistry());
  if (await writeNpmrc(target, npmrc)) copied.written.push('.npmrc');
  await writeSecrets(target);
  return { block, target, copied, listed, fromCheckout, platforms: listedNow };
}

async function scaffold(name: string, given: CreateOptions, check: PortCheck, claims: PortClaims) {
  const options = { ...given, extension: given.extension || given.standalone };
  const { block, target, copied, listed, fromCheckout, platforms } = await copyProject(
    name,
    options,
    check,
    claims,
  );
  await claims.claim(target, block);
  const commands = existsSync(join(target, '.git')) ? [] : [['init', '-q', '-b', 'main']];
  for (const args of commands) runGit(target, args);
  const commitSkipped = firstCommit(target);
  runGit(target, ['config', 'core.hooksPath', '.githooks']);
  const ports = productPorts(block);
  const folder = options.here ? null : name;
  const result = {
    created: name,
    path: target,
    block,
    ports,
    ...(options.extension
      ? { extension: { key: name, package: `${name}-extension`, path: `packages/${name}` } }
      : {}),
    next: nextCommands(folder, fromCheckout),
    agents: createAgents,
    platforms,
  };
  const skippedDefault = options.block === undefined && block !== '44';
  return { result, ...copied, listed, folder, fromCheckout, commitSkipped, skippedDefault };
}

function runGit(target: string, args: string[]) {
  const git = spawnSync('git', args, { cwd: target, encoding: 'utf8' });
  if (git.error) throw git.error;
  if (git.status !== 0) throw new Error(git.stderr.trim());
}

/** Use the person's identity; never guess one or change their Git configuration. */
function firstCommit(target: string): boolean {
  const git = (args: string[]) => spawnSync('git', args, { cwd: target, encoding: 'utf8' });
  if (git(['rev-parse', '--verify', 'HEAD']).status === 0) return false;
  for (const ident of ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT']) {
    if (git(['-c', 'user.useConfigOnly=true', 'var', ident]).status !== 0) return true;
  }
  runGit(target, ['add', '-A']);
  runGit(target, ['commit', '-q', '-m', 'chore: a new BuffCore product']);
  return false;
}

function printCreated(made: Awaited<ReturnType<typeof scaffold>>) {
  const { result, written, skipped, listed, folder, fromCheckout } = made;
  const number = (n: number) => new Intl.NumberFormat().format(n);
  if (made.skippedDefault)
    console.log(t('create.skippedBlock', { block: number(Number(result.block)) }));
  const kept = skipped.length
    ? t('create.kept', { count: number(skipped.length), files: skipped.join(', ') })
    : '';
  console.log(
    t('create.made', {
      name: result.created,
      path: result.path,
      count: number(written.length),
      kept,
    }),
  );
  if (listed !== 'same' && skipped.includes('AGENTS.md')) console.log(t('create.listed'));
  if (result.extension) console.log(t('create.extensionMade', result.extension));
  console.log(
    t(
      'create.ports',
      Object.fromEntries(Object.entries(result.ports).map(([key, port]) => [key, portText(port)])),
    ),
  );
  console.log(nextSteps(folder, fromCheckout));
  const repository = communityHome() && repositoryUrl();
  // The repository's line, beside the heart's star: not shown when the project's home is off.
  if (repository)
    console.log(`\n${communityT('create.star', { name: projectName(), url: repository })}`);
}

/** --json owns stdout: one line, exit 0 made, 1 refused, 2 could not run. */
export async function create(
  name: string,
  options: CreateOptions,
  command?: Pick<Command, 'getOptionValueSource'>,
  check: PortCheck = portFree,
  claims: PortClaims = machineClaims,
): Promise<void> {
  const finished = finishedAfter(Date.now());
  try {
    const given =
      command?.getOptionValueSource('block') === 'default'
        ? { ...options, block: undefined }
        : options;
    const made = await scaffold(name, given, check, claims);
    if (made.commitSkipped && !options.json) {
      console.error(t('create.firstCommit'));
    }
    if (options.json) {
      const result = made.commitSkipped
        ? { ...made.result, commitSkipped: 'no-git-identity' }
        : made.result;
      console.log(JSON.stringify(result));
      process.exitCode = 0;
    } else printCreated(made);
    finished(true);
    // A person at a terminal, never asked before: the one usage question (C8).
    if (!options.json) await askUsageInTerminal();
  } catch (error) {
    finished(false);
    const exitCode = error instanceof CreateRefused ? 1 : 2;
    if (!options.json)
      throw Object.assign(error instanceof Error ? error : new Error(String(error)), { exitCode });
    console.log(
      JSON.stringify({
        created: null,
        error: error instanceof Error ? error.message : String(error),
      }),
    );
    process.exitCode = exitCode;
  }
}

/** pnpm 9 reads this setting from .npmrc; keep an existing product's other settings. */
export async function writeNpmrc(target: string, registry: string | null): Promise<boolean> {
  const file = join(target, '.npmrc');
  const exists = existsSync(file);
  const before = exists ? await readFile(file, 'utf8') : '';
  const content = exists ? before : (registry ?? '');
  const setting = 'auto-install-peers=false';
  const pattern = /^[ \t]*auto-install-peers[ \t]*=.*$/gm;
  const after = pattern.test(content)
    ? content.replace(pattern, setting)
    : `${content}${content && !content.endsWith('\n') ? '\n' : ''}${setting}\n`;
  if (after === before) return false;
  await writeFile(file, after);
  return true;
}

/** The registry the user's npm config names for @buffcore. */
function buffcoreRegistry(): string {
  return (
    spawnSync('pnpm config get @buffcore:registry', { shell: true, encoding: 'utf8' }).stdout ?? ''
  );
}

/** The product's .npmrc for a registry, or null for npm's public one (or none). */
export function registryLine(registry: string): string | null {
  const url = registry.trim();
  if (!/^https?:\/\//.test(url) || /^https?:\/\/registry\.npmjs\.org\/?$/.test(url)) return null;
  return `@buffcore:registry=${url.endsWith('/') ? url : `${url}/`}\n`;
}
