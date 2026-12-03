/**
 * The publishing commands the limits refuse: a package (`npm publish`, and npm's shortened names
 * down to `npm pu`; `pnpm publish`, `yarn publish`, `yarn npm publish`, `bun publish`,
 * `lerna publish`, `changeset publish`) and a release (`gh release create|new|upload|edit|delete`,
 * and `delete-asset`; `gh api` calls that create or change one, gh-api-limits.ts). Every package
 * manager or `gh` named in a part is read, so `npx npm publish`, `pnpm exec changeset publish` and
 * `env X=1 npm publish` count too. Before the subcommand, the options each tool takes a value for skip that value
 * (`npm --registry x publish`, `gh -R owner/repo release create`); after any other option the next
 * word is the subcommand, so `pnpm --filter publish build` runs (a shape the parse does not follow
 * still goes to the card through the text fallback). Asking only for help (`pnpm publish --help`)
 * runs. Plain Node only: the hook runs it.
 */
import { programName } from './command-parts.ts';
import { GH_API_VALUED, releaseCall } from './gh-api-limits.ts';

/** The options before the subcommand that take the next word as their value, per tool. */
const VALUED: Record<string, Set<string>> = {
  npm: new Set([
    '--registry',
    '--prefix',
    '-C',
    '--workspace',
    '-w',
    '--userconfig',
    '--globalconfig',
    '--cache',
    '--loglevel',
    '--otp',
    '--tag',
    '--access',
    '--scope',
    '--location',
  ]),
  pnpm: new Set([
    '-C',
    '--dir',
    '--filter',
    '-F',
    '--filter-prod',
    '--workspace-dir',
    '--registry',
    '--reporter',
    '--loglevel',
    '--store-dir',
    '--modules-dir',
    '--lockfile-dir',
    '--tag',
    '--access',
    '--otp',
    '--publish-branch',
  ]),
  yarn: new Set(['--cwd', '--registry', '--otp', '--tag', '--access', '--modules-folder']),
  bun: new Set(['--cwd', '--registry', '--otp', '--tag', '--access', '--config', '-c']),
  lerna: new Set(['--loglevel', '--concurrency']),
  changeset: new Set(['--cwd']),
  gh: new Set(['-R', '--repo', '--hostname']),
};
/** Every option above, for the text fallback: their values are values, not a subcommand. */
export const VALUED_OPTIONS = [
  ...new Set([...Object.values(VALUED).flatMap((options) => [...options]), ...GH_API_VALUED]),
];
const RELEASE = new Set(['create', 'new', 'upload', 'edit', 'delete', 'delete-asset']);
/** npm resolves a shortened command name: from `pu`, the only name it can mean is `publish`. */
const PUBLISHES: Record<string, (word: string) => boolean> = {
  npm: (word) => word.length >= 2 && 'publish'.startsWith(word),
  pnpm: (word) => word === 'publish',
  yarn: (word) => word === 'publish',
  bun: (word) => word === 'publish',
  lerna: (word) => word === 'publish',
  changeset: (word) => word === 'publish',
};
const HELP = new Set(['--help', '-h']);

/**
 * The program a word names, without a pinned version (`npm@10`, `pnpm@latest`); the changesets
 * package run by its name (`npx @changesets/cli publish`) is its `changeset` command.
 */
const toolName = (word: string) =>
  /^@changesets\/cli(?:@[^@]*)?$/i.test(word)
    ? 'changeset'
    : programName(word).replace(/(?<=.)@[^@]*$/, '');

/** The index of the subcommand after `from` when `wanted` accepts it; -1 otherwise. */
function subcommandIs(
  words: string[],
  from: number,
  valued: Set<string>,
  wanted: (word: string) => boolean,
) {
  for (let index = from; index < words.length; index++) {
    const word = words[index] as string;
    if (!word.startsWith('-')) return wanted(word.toLowerCase()) ? index : -1;
    if (valued.has(word)) index++;
  }
  return -1;
}

/** A subcommand followed only by `--help` or `-h` shows its help and does nothing else. */
const helpOnly = (words: string[], at: number) =>
  words.length === at + 2 && HELP.has(words[at + 1] as string);

/** The publishing limit a part's words cross: a package or a release; nothing otherwise. */
export function publishLimit(words: string[]): 'publish' | 'release' | undefined {
  for (let index = 0; index < words.length; index++) {
    const name = toolName(words[index] as string);
    const publishes = PUBLISHES[name];
    if (publishes) {
      const at = subcommandIs(words, index + 1, VALUED[name] as Set<string>, publishes);
      if (at >= 0 && !helpOnly(words, at)) return 'publish';
    }
    if (name !== 'gh') continue;
    const valued = VALUED.gh as Set<string>;
    const api = subcommandIs(words, index + 1, valued, (word) => word === 'api');
    if (api >= 0 && releaseCall(words, api + 1)) return 'release';
    const release = subcommandIs(words, index + 1, valued, (word) => word === 'release');
    const at = release < 0 ? -1 : subcommandIs(words, release + 1, valued, (w) => RELEASE.has(w));
    if (at >= 0 && !helpOnly(words, at)) return 'release';
  }
}
