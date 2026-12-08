import { type MessageFormatElement, TYPE } from '@formatjs/icu-messageformat-parser';
import { printAST } from '@formatjs/icu-messageformat-parser/printer.js';
import { type Messages, parseMessage } from './catalog.ts';
import type { PseudoLocale } from './locale.ts';

const ACCENTED: Record<string, string> = {
  a: 'á',
  b: 'ƀ',
  c: 'ç',
  d: 'ð',
  e: 'é',
  f: 'ƒ',
  g: 'ĝ',
  h: 'ĥ',
  i: 'í',
  j: 'ĵ',
  k: 'ķ',
  l: 'ļ',
  m: 'ɱ',
  n: 'ñ',
  o: 'ó',
  p: 'þ',
  q: 'ǫ',
  r: 'ŕ',
  s: 'š',
  t: 'ţ',
  u: 'ú',
  v: 'ṽ',
  w: 'ŵ',
  x: 'ẋ',
  y: 'ý',
  z: 'ž',
  A: 'Á',
  B: 'Ɓ',
  C: 'Ç',
  D: 'Ð',
  E: 'É',
  F: 'Ƒ',
  G: 'Ĝ',
  H: 'Ĥ',
  I: 'Í',
  J: 'Ĵ',
  K: 'Ķ',
  L: 'Ļ',
  M: 'Ṁ',
  N: 'Ñ',
  O: 'Ó',
  P: 'Þ',
  Q: 'Ǫ',
  R: 'Ŕ',
  S: 'Š',
  T: 'Ţ',
  U: 'Ú',
  V: 'Ṽ',
  W: 'Ŵ',
  X: 'Ẋ',
  Y: 'Ý',
  Z: 'Ž',
};

/** Right-to-left override and pop directional formatting, written as code points so they stay visible. */
const RLO = String.fromCharCode(0x202e);
const PDF = String.fromCharCode(0x202c);

function mapLiterals(
  elements: MessageFormatElement[],
  fn: (text: string) => string,
): MessageFormatElement[] {
  return elements.map((el) => {
    if (el.type === TYPE.literal) return { ...el, value: fn(el.value) };
    if (el.type === TYPE.plural || el.type === TYPE.select) {
      const options = Object.fromEntries(
        Object.entries(el.options).map(([k, opt]) => [
          k,
          { ...opt, value: mapLiterals(opt.value, fn) },
        ]),
      );
      return { ...el, options };
    }
    if (el.type === TYPE.tag) return { ...el, children: mapLiterals(el.children, fn) };
    return el;
  });
}

function literalLength(elements: MessageFormatElement[]): number {
  return elements.reduce((n, el) => (el.type === TYPE.literal ? n + el.value.length : n + 4), 0);
}

/** Printable ASCII as its full-width form (`A` → `Ａ`), a space as the ideographic space. */
function wide(ch: string): string {
  const code = ch.charCodeAt(0);
  if (ch === ' ') return '　';
  return code > 0x20 && code < 0x7f && ch.length === 1 ? String.fromCharCode(code + 0xfee0) : ch;
}

/**
 * Pseudo-localize one ICU message, keeping placeholders, plurals and tags intact:
 * - `en-XA`: accented, in brackets, about 35% longer plus two, to catch hard-coded strings and
 *   truncation. It stands in for every real language's length in the snapshot's floor, so it stays
 *   at least as long as the longest: the two extra keep short labels as long as Russian and Spanish
 *   ones ("Save" is 11 long, "Сохранить" 9).
 * - `ar-XB`: each run of text reversed with bidi controls, to catch right-to-left breakage;
 * - `en-XC`: full-width characters and about 35% longer, padded with ideographs, to catch layouts
 *   that break with Chinese, Japanese or Korean text.
 */
export function pseudoLocalize(message: string, locale: PseudoLocale): string {
  const ast = parseMessage(message);
  if (locale === 'ar-XB') return printAST(mapLiterals(ast, (t) => (t.trim() ? RLO + t + PDF : t)));
  const cjk = locale === 'en-XC';
  const mapped = mapLiterals(ast, (t) =>
    [...t].map((ch) => (cjk ? wide(ch) : (ACCENTED[ch] ?? ch))).join(''),
  );
  const longer = Math.ceil(literalLength(ast) * 0.35);
  const padding = (cjk ? '漢' : '·').repeat(cjk ? Math.max(1, longer) : longer + 2);
  const wrapped: MessageFormatElement[] = [
    { type: TYPE.literal, value: cjk ? '［' : '[' },
    ...mapped,
    { type: TYPE.literal, value: cjk ? `${padding}］` : ` ${padding}]` },
  ];
  return printAST(wrapped);
}

export function pseudoCatalog(source: Messages, locale: PseudoLocale): Messages {
  return Object.fromEntries(
    Object.entries(source).map(([key, msg]) => [key, pseudoLocalize(msg, locale)]),
  );
}
