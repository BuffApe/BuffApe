import { homedir } from 'node:os';
import { SECRET_RULES } from '../commands/check-secrets.ts';
import { envValues } from './env-values.ts';

/**
 * The one door every byte of a problem report passes before it is shown, saved or sent (C9). It
 * fails closed: rather than know every secret, it masks the product's env values, any value under a
 * key that names a secret (in any syntax), anything shaped like a token (known prefixes, and any
 * long run that mixes letters and digits), key blocks, home folders, links' passwords, queries and
 * fragments, and addresses. A long hash may be masked with them; that is the price. It reduces the
 * risk: the person reading the cleaned draft before Send is the backstop. Always clean the whole
 * text first, then cut it (a cut can split a secret from what marks it).
 */

export { envValues } from './env-values.ts';

export interface CleanPlaces {
  /** The product's folder. */
  root: string;
  /** The person's home folder (`os.homedir()` when absent). */
  home?: string;
}

export const HIDDEN = '[hidden]';
export const EMAIL = '[email]';

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A folder written with either slash (or doubled ones) or URL-encoded, any case, not part of a longer name. */
function folderPattern(folder: string): RegExp | null {
  const trimmed = folder.replace(/[\\/]+$/, '');
  if (trimmed.length < 2) return null;
  const parts = trimmed.split(/[\\/]+/);
  const plain = parts.map(literal).join('[\\\\/]+');
  const encoded = parts.map((p) => literal(encodeURIComponent(p))).join('(?:%5C|%2F)+');
  return new RegExp(`(?:${plain}|${encoded})(?![\\w.-])`, 'gi');
}

/** A private key block (also PGP's): with no END, to the end of the text. */
const KEY_BLOCK =
  /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|$)/g;
/** An END whose BEGIN was cut away: back to the start of the text. */
const LONE_END = /^[\s\S]*-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----/;

const SECRET_WORD =
  '(?:token|secret|pass|pwd|key|auth|cookie|session|credential|creds|private|signature|sig|jwt|otp|bearer)';
/** A value: quoted (also with escaped quotes, a JSON string inside a JSON string), or up to a stop. */
const VALUE = `(?!\\[hidden\\])(?:\\\\"[^"\\\\\\n]*\\\\"|"(?:[^"\\\\\\n]|\\\\.)*"|'(?:[^'\\\\\\n]|\\\\.)*'|[^\\s,;&"'}\\]<]+)`;
/** A secret-named key, bare or quoted (a quoted one may hold spaces: `"API Key"`); bounded, so linear. */
const KEY = `(?:(?<q>\\\\?["'])[\\w .-]{0,40}${SECRET_WORD}[\\w .-]{0,40}\\k<q>|[\\w.-]{0,40}${SECRET_WORD}[\\w.-]{0,40})`;
/** `=`, `:`, `:=`, `=>`, the value on the same line or the next. */
const SEP = '[ \\t]*(?::=|=>|[:=])[ \\t]*(?:\\r?\\n[ \\t]*)?';
/** `k=v`, `k: v`, `"k": "v"`, `'k': 'v'`, `export K=v`, an npmrc's `//host/:_auth…=v`: the value goes. */
const BY_KEY = new RegExp(
  `(${KEY}${SEP})(?:(?:Bearer|Basic|Token)[ \\t]+(?:token=)?)?${VALUE}`,
  'gi',
);
/** `--token v`, `--api-key=v`. */
const BY_FLAG = new RegExp(`(--[\\w-]{0,40}${SECRET_WORD}[\\w-]{0,40}(?:=|[ \\t]+))${VALUE}`, 'gi');
/** `<password>v</password>`. */
const BY_TAG = new RegExp(`<([\\w.-]{0,40}${SECRET_WORD}[\\w.-]{0,40})>[^<]*</\\1>`, 'gi');
/** URL-encoded pairs: `password%3Dv`, `%22token%22%3A%22v%22`. */
const BY_ENCODED_KEY = new RegExp(
  `([\\w.-]{0,40}${SECRET_WORD}[\\w.-]{0,40}(?:%22)?(?:%3D|%3A)(?:%22)?)[^\\s&"'%]+`,
  'gi',
);

const RULES = SECRET_RULES.map(({ pattern }) => new RegExp(pattern.source, `${pattern.flags}g`));
/** Tokens by their shape, wherever they stand. */
const SHAPES = [
  /\b(?:npm_|gh[opsur]_|github_pat_|glpat-|xox[abprs]-|sk-|[prs]k_(?:live|test)_)[\w-]{8,}/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\beyJ[\w-]+\.eyJ[\w-]+\.[\w-]*/g,
  /\b(?:Bearer|Basic)\s+[\w.~+/=-]{8,}/gi,
];
/** Any long run of token characters: masked when it holds a digit, or both cases and no slash. */
const LONG_RUN = /[A-Za-z0-9+/_=-]{32,}/g;
const tokenLike = (run: string) =>
  /\d/.test(run) && /[A-Za-z]/.test(run)
    ? true
    : /[a-z]/.test(run) && /[A-Z]/.test(run) && !run.includes('/');

/** A link with a scheme, up to the next space: its password, query and fragment go. */
const LINK = /\b[a-z][\w+.-]{0,20}:\/\/\S+/gi;
/** The same link URL-encoded inside another: its query and fragment go. */
const ENCODED_LINK = /\b[a-z][\w+.-]{0,20}%3A%2F%2F\S+/gi;
/** `user:password@host` without a scheme. */
const USERINFO = /[^\s:/@'"]{1,64}:[^\s@'"]{1,256}@(?=[\w-])/g;
/** A query or fragment on anything that looks like a path or a host, whatever follows it. */
const QUERY = /(?<=[\p{L}\p{N}/._~%\]-])[?#][^\s"<>`]+/gu;
/** An address (also URL- or HTML-encoded); its domain ends in letters, so `cli@0.8.54` is no address. */
const MAIL =
  /[\p{L}\p{N}._%+-]{1,64}(?:@|%40|&#64;)(?:(?:[\p{L}\p{N}-]+\.)+\p{L}{2,}|localhost\b)/giu;
/**
 * Anyone's home folder, whoever's report it is: `/home/<name>`, `/Users/<name>`, `C:\Users\<name>`
 * (any case, doubled separators), the whole name up to the next separator; and URL-encoded.
 */
const ANY_HOME = /(?:\b[A-Za-z]:)?[\\/]+(?:home|users)[\\/]+[^\\/\n"`<>:;,()]+/gi;
const ENCODED_HOME =
  /(?:[A-Za-z]%3A)?(?:%5C|%2F)+(?:home|users)(?:%5C|%2F)+(?:(?!%5C|%2F)[^\s/\\"<>])+/gi;

/** A link without its password, query string and fragment. */
const plainLink = (link: string) =>
  link.replace(/^([a-z][\w+.-]*:\/\/)\S*@/i, '$1').replace(/[?#].*$/, '');

/** Builds the cleaner for one product: read its env values once, then clean any whole text. */
export function cleaner({ root, home = homedir() }: CleanPlaces): (text: string) => string {
  const masked = envValues(root);
  const product = folderPattern(root);
  const person = folderPattern(home);
  // To a fixpoint (at most 3 passes): a second cleaning of a shown draft never changes it.
  const fixpoint = (text: string) => {
    let out = once(text);
    for (let pass = 1; pass < 3; pass++) {
      const next = once(out);
      if (next === out) break;
      out = next;
    }
    return out;
  };
  return fixpoint;
  function once(text: string): string {
    // Keys first: an env value that is itself a key word must not hide the key.
    let out = text
      .replace(BY_TAG, `<$1>${HIDDEN}</$1>`)
      .replace(BY_ENCODED_KEY, `$1${HIDDEN}`)
      .replace(BY_KEY, `$1${HIDDEN}`)
      .replace(BY_FLAG, `$1${HIDDEN}`);
    for (const value of masked) out = out.split(value).join(HIDDEN);
    out = out.replace(KEY_BLOCK, HIDDEN).replace(LONE_END, HIDDEN);
    if (product) out = out.replace(product, '<product>');
    if (person) out = out.replace(person, '~');
    out = out.replace(ANY_HOME, '~').replace(ENCODED_HOME, '~');
    out = out
      .replace(LINK, plainLink)
      .replace(ENCODED_LINK, (link) => link.replace(/%3F.*|%23.*/i, ''));
    out = out.replace(USERINFO, '').replace(QUERY, '');
    for (const rule of [...SHAPES, ...RULES]) out = out.replace(rule, HIDDEN);
    out = out.replace(LONG_RUN, (run) => (tokenLike(run) ? HIDDEN : run));
    return out.replace(MAIL, EMAIL);
  }
}

/** A stack's lines, each trimmed to the package path (`@buffcore/cli/…`, `node_modules/x/…`). */
export function trimStack(stack: string): string {
  return stack
    .split('\n')
    .map((line) =>
      line
        .replace(/(?:[A-Za-z]:)?[^\s()]*[\\/]node_modules[\\/]/g, '')
        .replace(/(?:[A-Za-z]:)?[^\s()]*[\\/](packages[\\/][^\s()]+)/g, '$1'),
    )
    .join('\n');
}
