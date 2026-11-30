/** Canonical token shapes (the policy tests walk each row):
 * | Shape | Result |
 * | One-letter drive + colon, with any suffix or none | Hide the message. |
 * | Scheme/colon with a suffix, including after punctuation | Hide the message. |
 * | Letters (two or more) + one final colon | Keep as a label. |
 * | Any tilde (including decorated starts and assignments) | Hide the message. |
 * | Numeric ratios; short word pairs; no-.../... rules | Keep. |
 * | Other plain word/markup tokens, at most 120 characters | Keep. |
 */
function allowedToken(token: string): boolean {
  const word = token.replace(/^["'([{<]+/u, '');
  if (word.length > 120 || /node_modules/iu.test(word) || /~/u.test(word)) return false;
  if (/^[a-z]:/iu.test(word)) return false;
  if (/^[a-z][a-z\d+.-]*:/iu.test(word) && !/^[a-z]{2,}:$/iu.test(word)) return false;
  // Punctuation includes Windows path-list separators, quotes, brackets and assignments.
  if (/[\p{P}\p{S}][a-z][a-z\d+.-]*:/iu.test(word)) return false;
  if (/:\d+[:)]/u.test(word)) return false;
  if (/^[\p{N}]+(?:\/[\p{N}]+){1,2}$/u.test(word)) return true;
  if (word.length <= 12 && /^[\p{L}]+\/[\p{L}]+$/u.test(word)) return true;
  if (/^no-[\p{L}-]+\/[\p{L}-]+$/u.test(word)) return true;
  return /^[\p{L}\p{N}][\p{L}\p{N}_'\u2019.,:;!?()[\]{}"\-+*=<>#%&@~^|]*$/u.test(word);
}

export function stackFrame(line: string): boolean {
  return line.trimStart().startsWith('at ') && /:\d+/u.test(line);
}

export function allowedMessage(text: string): boolean {
  return text.split(/\r\n?|\n|\u2028|\u2029/u).every((line) => {
    const tokens = line.trim().split(/\s+/u).filter(Boolean);
    return !stackFrame(line) && tokens.every(allowedToken);
  });
}
