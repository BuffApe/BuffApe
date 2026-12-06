import { secretHits } from '../check-secrets.ts';
import { type PackFile, readPackage } from './pack-files.ts';
import { t } from './share-text.ts';

/**
 * What `ape extension pack` refuses to hand on: a secret (the rules `ape check secrets` runs), an
 * email or phone number that looks like a real person's, the product's own name, and any file it
 * may not ship (`pack-files.ts`). A finding names the file and line, never the value. A value in
 * the product's `secrets-allow.txt` (reviewed, public by design) is not a finding.
 * Every pattern here runs in time linear in the line: each starts at a boundary and is capped.
 * (Where a pattern is written, it is also spelled so that its own source does not match it.)
 */
export interface Finding {
  file: string;
  line?: number;
  kind: 'secret' | 'secretFile' | 'hidden' | 'notText' | 'email' | 'phone' | 'name' | 'nameFile';
  message: string;
}

/** A local part of 1 to 64 characters starting at a boundary, then up to 8 labels of 63. */
const EMAIL = /(?<![\w.+-])[\w.+-]{1,64}@([a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63}){1,8})(?![\w-])/gi;
/** Domains kept for examples and tests (RFC 2606, 6761), and placeholders. */
const EXAMPLE_DOMAIN =
  /(?:^|\.)(?:example\.(?:com|net|org)|[\w-]+\.(?:test|example|invalid|localhost|local|internal))$|^(?:example|localhost)$/i;
/** Endings that are a file's, not a domain's: `logo@2x.png`, `icon@3x.webp`. */
const FILE_ENDING =
  /^(?:png|jpe?g|gif|svg|webp|avif|ico|bmp|tiff?|js|mjs|cjs|ts|tsx|jsx|json|css|scss|html?|md|txt|xml|ya?ml|map|wasm|woff2?|ttf|otf|mp[34]|mov|pdf|zip|gz|tgz|lock)$/i;
/** A real-looking address: its last label letters and not a file ending, no label all digits. */
function realEmail(domain: string): boolean {
  const labels = domain.split('.');
  const tld = labels.at(-1) ?? '';
  if (!/^[a-z]{2,24}$/i.test(tld) || FILE_ENDING.test(tld)) return false;
  if (labels.some((label) => /^\d+$/.test(label))) return false;
  return !EXAMPLE_DOMAIN.test(domain);
}

/**
 * Phone numbers, kept to shapes a real number has so dates, versions, ids and drawings pass:
 * - a `+` and a country code with 10 to 15 digits however grouped;
 * - North American 3-3-4 with separators, unless it is one of a run of numbers (an SVG path,
 *   `M 210 320 1240`): never after a path command letter or a number, never before a number;
 * - 10 digits alone, area code and exchange starting 2 to 9, only as a whole quoted value or after
 *   `tel:` (a bare constant such as 2147483647 is a number, not a phone);
 * - a UK number from 0 (07xxx xxxxxx, or 0 and 10 digits alone).
 * The fictional ranges pass: 555-0100 to 555-0199, and 07700 900000 to 900999.
 */
const PHONES = [
  /(?<![\w.+])\+\d(?:[\s.-]?\(?\d\)?){9,14}(?![\w.])/g,
  /(?<![\w.]|\d[\s,]{1,3}|(?:^|[\s,"'])[MLHVCSQTAZmlhvcsqtaz][\s,]?)\(?[2-9]\d{2}\)?[\s.-]\d{3}[\s.-]\d{4}(?![\w.]|[\s,]{1,3}-?\d)/g,
  /(?<=['"`>]|tel:)[2-9]\d{2}[2-9]\d{6}(?=['"`<])/g,
  /(?<![\w.-])0[1-9]\d{3}[\s-]?\d{6}(?![\w.-])/g,
];
const FICTIONAL_PHONE = /555[\s.)-]*01\d\d|7700[\s.-]?900\d{3}/;
const NOT_PHONES = new Set(['2147483647', '2147483648', '4294967295', '4294967296']);
const phonesIn = (line: string) =>
  PHONES.flatMap((pattern) =>
    [...line.matchAll(pattern)]
      .map(([phone]) => phone)
      .filter((phone) => !FICTIONAL_PHONE.test(phone) && !NOT_PHONES.has(phone)),
  );

/** A text's words, lower case: split at every non-letter-or-digit and at camelCase, in one pass. */
export function words(text: string): string[] {
  const out: string[] = [];
  let word = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    const lower = c >= 'a' && c <= 'z';
    const upper = c >= 'A' && c <= 'Z';
    if (!lower && !upper && !(c >= '0' && c <= '9')) {
      if (word) out.push(word);
      word = '';
      continue;
    }
    const before = text[i - 1] ?? '';
    const next = text[i + 1] ?? '';
    // `brightPaws`, `v2Api`: a capital after a small letter or digit; `HTTPServer`: the last
    // capital of a run when a small letter follows.
    const startsWord =
      upper &&
      word !== '' &&
      (/[a-z0-9]/.test(before) || (/[A-Z]/.test(before) && next >= 'a' && next <= 'z'));
    if (startsWord) {
      out.push(word);
      word = '';
    }
    word += c.toLowerCase();
  }
  if (word) out.push(word);
  return out;
}

/**
 * The product's name in any spelling: `bright-paws`, `Bright Paws`, `brightPawsApi`, `BRIGHTPAWS`.
 * Its letters joined must equal one to four neighbouring words joined.
 */
function namedIn(name: string) {
  const joined = words(name).join('');
  return (text: string) => {
    const list = words(text);
    for (let start = 0; start < list.length; start++) {
      let run = '';
      for (let end = start; end < Math.min(list.length, start + 4); end++) {
        run += list[end];
        if (run === joined) return true;
        if (run.length >= joined.length) break;
      }
    }
    return false;
  };
}

/** Each finding in one file's text; `allowed` are the product's reviewed public values. */
export function scanText(
  file: string,
  text: string,
  productName: string,
  allowed: readonly string[] = [],
): Finding[] {
  const found: Finding[] = [];
  const add = (kind: 'secret' | 'email' | 'phone' | 'name', line: number, values = {}) =>
    found.push({ file, line, kind, message: t(`share.pack.${kind}`, { file, line, ...values }) });
  const reviewed = (value: string) => allowed.some((entry) => entry.includes(value));
  for (const { line, rule } of secretHits(text, allowed)) add('secret', line, { rule });
  const named = namedIn(productName);
  for (const [index, raw] of text.split('\n').entries()) {
    const line = index + 1;
    if (
      [...raw.matchAll(EMAIL)].some(
        ([email, domain]) => realEmail(domain ?? '') && !reviewed(email),
      )
    )
      add('email', line);
    if (phonesIn(raw).some((phone) => !reviewed(phone))) add('phone', line);
    if (named(raw)) add('name', line, { name: productName });
  }
  return found;
}

/** Every finding in the package, and the files to ship: exactly the bytes that were scanned. */
export async function scanPackage(
  dir: string,
  productName: string,
  allowed: readonly string[] = [],
) {
  const { files, refused } = await readPackage(dir);
  const findings: Finding[] = refused.map(({ file, why }) => ({
    file,
    kind: why,
    message: t(`share.pack.${why}`, { file }),
  }));
  const named = namedIn(productName);
  for (const { file, text } of files as PackFile[]) {
    if (named(file))
      findings.push({
        file,
        kind: 'nameFile',
        message: t('share.pack.nameFile', { file, name: productName }),
      });
    findings.push(...scanText(file, text, productName, allowed));
  }
  return { files, findings };
}
