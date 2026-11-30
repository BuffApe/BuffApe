// Hidden values use exact and NFKC match. Deliberate C1 CSI (U+009B) or combining-mark
// insertions, and look-alikes such as dotless i, may remain in diagnostics.
const ansi =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: terminal escape sequences are removed at capture.
  /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b\u009c]*(?:\u0007|\u001b\\|\u009c))|\u009b[0-?]+[ -/]*[@-~]|\u009d[^\u0007\u001b\u009c]*(?:\u0007|\u001b\\|\u009c)/gu;
const ignored =
  /[\p{C}\p{Cf}\p{Default_Ignorable_Code_Point}\p{Variation_Selector}]|\u115f|\u1160|\u3164|\uffa0|\u034f/gu;

function controls(text: string): string {
  // Repair interrupted ANSI first, preserving only its delimiters until the ANSI pass.
  // Bare C0/C1 characters must not consume the following secret letter as a terminal escape.
  return text
    .replace(/\r\n?|[\u2028\u2029]/gu, '\n')
    .replace(ignored, (char) =>
      char === '\n' || [7, 27, 155, 156, 157].includes(char.codePointAt(0) ?? 0) ? char : '',
    )
    .replace(ansi, '')
    .replace(ignored, (char) => (char === '\n' ? char : ''));
}

/** Canonicalize before redaction and validation; a fourth encoding layer is refused. */
export function normalizeSnapshotText(text: string): string {
  let value = controls(text).normalize('NFKC');
  for (let depth = 0; depth < 3 && /%[a-f0-9]{2}/iu.test(value); depth++) {
    try {
      value = controls(decodeURIComponent(value)).normalize('NFKC');
    } catch {
      return '\uFFFD';
    }
  }
  return /%[a-f0-9]{2}/iu.test(value) ? '\uFFFD' : value;
}

/** The text as written (percent signs included), with control and format characters gone. */
export const normalizeSnapshotRaw = (text: string): string => controls(text).normalize('NFKC');
