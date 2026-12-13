/**
 * The limits' fail-safe: a command's whole text, read for every limit's words whatever the shape
 * around them. When the parse (limits.ts) refused nothing but the text still mentions a limit,
 * the call goes to the person's card for Allow once, so a shape the parse misses costs one click,
 * not a hole. Case does not count; line continuations are joined first, and the text is also read
 * with its quotes and escapes taken out (`'gi't pu\sh`). Plain Node only: the hook runs it.
 */
import { VALUED_OPTIONS } from './publish-limits.ts';
import { SECRET_FOLDERS } from './secret-folders.ts';

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A word on its own, not inside a longer word or file name. */
const word = (pattern: string, after = '(?![\\w-])') =>
  new RegExp(`(?<![\\w.-])(?:${pattern})${after}`, 'gi');

const GIT = /(?<![\w.])git(?!\w)/i;
const PUSH = /(?<![\w.])(?:push|send-pack)(?!\w)/i;
const APE = word('ape');
const DEPLOY = word('deploy');
const CLI = /@buffcore\/cli/i;
/** `ape` (or its package) and a consent command whose next word is a shell expansion. */
const EXPANDED = new RegExp(
  [
    String.raw`(?<![\w.-])(?:ape(?:\.mjs|\.cmd)?|@buffcore/cli\S*)\s+(?:-\S+\s+)*`,
    String.raw`(usage|report|letter)\s+(?:-\S+\s+)*["']?(?:\$\{|\$\(|${'`'})`,
  ].join(''),
  'i',
);
const USAGE = word('usage');
const ON = word('on');
const LETTER = word('letter');
const REPORT = word('report');
const SEND = word('send');
const PRODUCTION = /(?<![\w-])\.env\.(?:production|prod|staging)(?![\w-])[\w.-]*/i;
const SECRETS = word([...SECRET_FOLDERS].map(escaped).join('|'), '(?![\\w.-])');
const DOWNLOAD_NAMES = [
  'curl',
  'wget2?',
  'aria2c',
  'iwr',
  'irm',
  'invoke-webrequest',
  'invoke-restmethod',
  'start-bitstransfer',
  'bitsadmin',
  'net\\.webclient',
  'downloadstring',
  'downloadfile',
];
const DOWNLOADS = word(`(?:${DOWNLOAD_NAMES.join('|')})(?:\\.exe)?`, '(?![\\w.-])');

// Publishing: a package manager and `publish` (or npm's shortened names, down to `pu`), or `gh`,
// `release` and a verb that changes one, or `gh api`, a repository's releases and a method or
// field that changes one. A path or a longer word (`src/publish.ts`,
// `publish-docs`) is not the subcommand; nor is one asked only for its help (`publish --help`,
// `npm help publish`), which is taken out of the text first.
const MANAGER = /(?<![\w.-])(npm|pnpm|yarn|bun|lerna|changeset)s?(?![\w-])/i;
const PUBLISH = /(?<![\w./\\-])pu(?:b(?:l(?:i(?:sh?)?)?)?)?(?![\w./\\-])/i;
const GH = /(?<![\w.-])gh(?![\w-])/i;
const RELEASE = /(?<![\w./\\-])release(?![\w./\\-])/i;
const VERBS = 'create|new|upload|edit|delete(?:-asset)?';
const API = /(?<![\w.-])api(?![\w.-])/i;
const RELEASES = /(?<![\w-])repos\/\S*\/releases(?![\w-])/i;
const METHOD = /(?<!\S)(?:-X\s*|--method[\s=]+)(\w+)/gi;
const CHANGES =
  /(?<![\w-])(?:post|patch|put|delete)(?![\w-])|(?<!\S)(?:-[fF]|--(?:raw-)?field|--input)(?![\w-])/i;
/** A method named that changes; with none named, fields (gh's POST) or a changing verb at all. */
const apiChange = (text: string) => {
  const methods = [...text.matchAll(METHOD)].map((match) => (match[1] as string).toUpperCase());
  if (!methods.length) return CHANGES.test(text);
  return methods.some((method) => method !== 'GET' && method !== 'HEAD');
};
const RELEASE_CHANGE = new RegExp(`(?<![\\w./\\\\-])(?:${VERBS})(?![\\w./\\\\-])`, 'i');
const HELP = new RegExp(
  `(?<![\\w./\\\\-])(?:(?:pu\\w*|${VERBS})\\s+(?:--help|-h)|help\\s+pu\\w*)(?=\\s*(?:$|[;&|)'"\\r\\n]))`,
  'gi',
);
/** A value-taking option and its value (`--filter publish`): case counts, as `-C` is not `-c`. */
const VALUES = new RegExp(`(?<!\\S)(?:${VALUED_OPTIONS.join('|')})(?:\\s+|=)\\S+`, 'g');

const CERTUTIL = /(?<![\w.-])certutil(?:\.exe)?(?![\w-])/i;
const URLCACHE = /[-/]urlcache(?![\w-])/i;

const first = (pattern: RegExp, text: string) => {
  pattern.lastIndex = 0;
  return pattern.exec(text)?.[0];
};

/** The text with the turn's own folder taken out, so a product kept under `secrets/` still works. */
function withoutFolder(text: string, cwd: string): string {
  const parts = cwd
    .split(/[\\/]+/)
    .filter(Boolean)
    .map(escaped);
  if (!parts.length) return text;
  return text.replace(new RegExp(parts.join('[\\\\/]+'), 'gi'), '.');
}

/**
 * `ape usage on`, `ape letter` or `ape report send`, by `ape` or its package's name, or with a
 * shell expansion where the command's own word stands (`ape usage ${X:-on}`,
 * `ape report $(echo send)`); an expansion anywhere else counts for nothing.
 */
function consentMention(text: string): string | undefined {
  const built = EXPANDED.exec(text)?.[1]?.toLowerCase();
  if (built)
    return built === 'usage'
      ? 'ape usage on'
      : `ape ${built === 'report' ? 'report send' : 'letter'}`;
  if (!first(APE, text) && !CLI.test(text)) return undefined;
  if (first(USAGE, text) && first(ON, text)) return 'ape usage on';
  if (first(LETTER, text)) return 'ape letter';
  if (first(REPORT, text) && first(SEND, text)) return 'ape report send';
}

function mentionIn(text: string, cwd: string): string | undefined {
  // `git stash push` keeps work locally; any other `push` in the text still counts.
  if (GIT.test(text) && PUSH.test(text.replace(/\bstash\s+push\b/gi, ''))) return 'git push';
  if (first(APE, text) && first(DEPLOY, text)) return 'ape deploy';
  const consent = consentMention(text);
  if (consent) return consent;
  const asked = text.replace(HELP, '').replace(VALUES, ' ');
  const manager = MANAGER.exec(asked)?.[1];
  if (manager && PUBLISH.test(asked)) return `${manager.toLowerCase()} publish`;
  if (GH.test(asked) && RELEASE.test(asked) && RELEASE_CHANGE.test(asked)) return 'gh release';
  if (GH.test(text) && API.test(text) && RELEASES.test(text) && apiChange(text))
    return 'gh api releases';
  const settings = PRODUCTION.exec(text)?.[0];
  if (settings) return settings;
  const secret = first(SECRETS, withoutFolder(text, cwd))?.toLowerCase();
  if (secret) return secret;
  // `certutil -urlcache` fetches a URL; its other uses read local files.
  if (CERTUTIL.test(text) && URLCACHE.test(text)) return 'certutil';
  return first(DOWNLOADS, text)?.toLowerCase();
}

/** A mention that names a download (`curl`, `certutil`), not a limit refused at every level. */
export const isDownloadMention = (mention: string) =>
  mention === 'certutil' || first(DOWNLOADS, mention) === mention;

/**
 * The limit a command's text mentions, as the card names it (`git push`, `ape deploy`,
 * `npm publish`, `gh release`, `.ssh`, `.env.production`, `curl`); nothing when it mentions none.
 */
export function mentionedLimit(command: string, cwd: string): string | undefined {
  const joined = command.replace(/[\\`^]\r?\n/g, '');
  const plain = joined.replace(/['"`^]/g, '').replace(/\\(?=[\w.])/g, '');
  return (mentionIn(joined, cwd) ?? mentionIn(plain, cwd))?.slice(0, 80);
}
