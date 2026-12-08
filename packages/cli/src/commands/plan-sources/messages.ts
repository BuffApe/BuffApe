import { createI18n } from '@buffcore/i18n';
import { en } from './messages.en.ts';
import { es } from './messages.es.ts';

const messages = createI18n({ catalogs: [{ en, es }] });

export const t = (key: string, values?: Record<string, unknown>) =>
  messages.t(new Intl.NumberFormat().resolvedOptions().locale, key, values);

/** A line that looks like a secret: where it is and which rule matched, never its value. */
export interface SecretLine {
  path: string;
  line: number;
  rule: string;
  /** A copy without it can be kept safely (a file brought as itself, nothing flagged after the cut). */
  cut?: boolean;
}

/** A refusal of the whole addition: nothing was written, and the message says why. */
export class SourcesRefused extends Error {
  /** Set when the refusal is a secret inside a file, so a page can offer to cut that line. */
  secret?: SecretLine;
}

export const refuse = (key: string, values?: Record<string, unknown>) =>
  new SourcesRefused(t(key, values));
