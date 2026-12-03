/**
 * A `gh api` call that creates or changes a release: a method other than GET or HEAD on a
 * repository's releases (`repos/{owner}/{repo}/releases`, an asset upload on uploads.github.com
 * included). gh's method is `-X`/`--method` when given (`-XPOST`, `--method=patch`); otherwise
 * POST when the call sends fields or a body (`-f`, `-F`, `--field`, `--raw-field`, `--input`),
 * GET when it sends none. So `gh api repos/o/r/releases` and `gh api -X GET … -f per_page=5`
 * read and run. Plain Node only: the hook runs it.
 */

/** `gh api`'s options that take the next word as their value. */
export const GH_API_VALUED = [
  '-X',
  '--method',
  '-H',
  '--header',
  '-f',
  '--raw-field',
  '-F',
  '--field',
  '--input',
  '-q',
  '--jq',
  '-t',
  '--template',
  '-p',
  '--preview',
  '--cache',
  '--hostname',
];
const VALUED = new Set(GH_API_VALUED);
const SENDS = new Set(['-f', '--raw-field', '-F', '--field', '--input']);
const READS = new Set(['GET', 'HEAD']);
/** A repository's releases, as a path, a `{owner}/{repo}` template or a whole URL. */
export const RELEASES_PATH = /(?:^|\/)repos\/[^/\s]+\/[^/\s]+\/releases(?=$|[/?#])/i;

/** An option's name and its attached value (`-XPOST`, `--method=POST`, `-fname=x`). */
function option(word: string): { name: string; value?: string } {
  const long = /^(--[\w-]+)=(.*)$/s.exec(word);
  if (long) return { name: long[1] as string, value: long[2] };
  const short = /^(-[A-Za-z])(.+)$/s.exec(word);
  if (short && VALUED.has(short[1] as string)) return { name: short[1] as string, value: short[2] };
  return { name: word };
}

/** The endpoint with its `%`-escapes read (`repos/o/r/%72eleases`), as gh sends it. */
function decoded(endpoint: string): string {
  try {
    return decodeURIComponent(endpoint);
  } catch {
    return endpoint.replace(/%[0-9a-f]{2}/gi, (code) =>
      String.fromCharCode(Number.parseInt(code.slice(1), 16)),
    );
  }
}

/** True when the words after `gh api` (from `from`) create or change a release. */
export function releaseCall(words: string[], from: number): boolean {
  let endpoint: string | undefined;
  let method: string | undefined;
  let sends = false;
  for (let index = from; index < words.length; index++) {
    const word = words[index] as string;
    if (!word.startsWith('-') || word === '-') {
      endpoint ??= word;
      continue;
    }
    const { name, value: attached } = option(word);
    const value = attached ?? (VALUED.has(name) ? words[++index] : undefined);
    if (name === '-X' || name === '--method') method = value?.toUpperCase();
    if (SENDS.has(name)) sends = true;
  }
  if (!endpoint || !RELEASES_PATH.test(decoded(endpoint))) return false;
  return !READS.has(method ?? (sends ? 'POST' : 'GET'));
}
