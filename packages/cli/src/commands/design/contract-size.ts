// The design contract stays a contract: `design/DESIGN.md` says the direction, the voice, the
// tokens' use and the components' rules, and per-screen specs live in `design/screens.md`. A
// contract past its size, or one section past its own, is a warning, never a failure.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createI18n } from '@buffcore/i18n';
import { en } from './tells.en.ts';
import { es } from './tells.es.ts';

const messages = createI18n({ catalogs: [{ en, es }] });

/** About 40 KB for the whole contract, about 15 KB for one `## ` section. */
export const CONTRACT_LIMIT = 40 * 1024;
export const SECTION_LIMIT = 15 * 1024;

const kb = (bytes: number) => Math.round(bytes / 1024);

/** Each `## ` heading and its size in bytes, heading line included, to the next `## `. */
function sectionSizes(text: string): { heading: string; bytes: number }[] {
  const found: { heading: string; bytes: number }[] = [];
  for (const line of text.split('\n')) {
    if (line.startsWith('## ')) found.push({ heading: line.slice(3).trim(), bytes: 0 });
    const current = found.at(-1);
    if (current) current.bytes += Buffer.byteLength(line, 'utf8') + 1;
  }
  return found;
}

/** The warnings for a contract's text: the whole past its limit, and each section past its own. */
export function contractSizeLines(text: string, locale: 'en' | 'es' = 'en'): string[] {
  const t = (key: string, values: Record<string, unknown>) => messages.t(locale, key, values);
  const lines: string[] = [];
  const bytes = Buffer.byteLength(text, 'utf8');
  if (bytes > CONTRACT_LIMIT)
    lines.push(t('design.contractSize', { size: kb(bytes), limit: kb(CONTRACT_LIMIT) }));
  for (const section of sectionSizes(text))
    if (section.bytes > SECTION_LIMIT)
      lines.push(
        t('design.sectionSize', {
          heading: section.heading,
          size: kb(section.bytes),
          limit: kb(SECTION_LIMIT),
        }),
      );
  return lines;
}

/** `ape design check`'s size warnings for `design/DESIGN.md`, in the person's language. */
export async function contractSizeWarnings(root: string): Promise<string[]> {
  const locale = /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en';
  const text = await readFile(join(root, 'design', 'DESIGN.md'), 'utf8').catch(() => '');
  return contractSizeLines(text.replace(/\r\n/g, '\n'), locale);
}
