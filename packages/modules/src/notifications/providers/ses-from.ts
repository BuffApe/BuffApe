import { cleanFromName, fromAddress, fromHeader } from '@buffcore/server';

/** The most raw bytes one encoded-word holds: 45 become 60 base64 characters, 75 with its frame. */
const WORD_BYTES = 45;

/** A name as RFC 2047 encoded-words (`=?UTF-8?B?…?=`), none over 75 characters, never mid-character. */
function encodedWords(name: string): string {
  const words: string[] = [];
  let chunk = '';
  for (const char of name) {
    if (chunk && Buffer.byteLength(chunk + char) > WORD_BYTES) {
      words.push(chunk);
      chunk = '';
    }
    chunk += char;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w, 'utf8').toString('base64')}?=`).join(' ');
}

/** The name before `<` in a `Name <addr>` from, without its quotes ('' for a bare address). */
function nameOf(from: string): string {
  const open = from.lastIndexOf('<');
  return open < 0
    ? ''
    : from
        .slice(0, open)
        .trim()
        .replace(/^"(.*)"$/, '$1');
}

/**
 * The From header for SES: {@link fromHeader} for a plain name, and for one with non-ASCII
 * characters the name as encoded-words (a quoted name holds only ASCII), which is what SES wants.
 * Without `fromName` the service's own name, if it has one, is treated the same way.
 */
export function sesFromHeader(from: string, fromName?: string): string {
  const name = fromName === undefined ? nameOf(from) : cleanFromName(fromName);
  if (!/\P{ASCII}/u.test(name)) return fromHeader(from, fromName);
  return `${encodedWords(name)} <${fromAddress(from)}>`;
}
