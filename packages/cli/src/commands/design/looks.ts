// The Brand step's three looks of the product's own (`design/looks.ts`), and the study of products
// like it they come from (`design/references.md`): what the studio shows while the agent works.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { lookChange, type Theme, themes } from '@buffcore/tokens';
import { themeLoaders } from './sources.ts';
import { resolveMode } from './state.ts';
import { themeSources } from './theme-sources.ts';

/** One look as `design/looks.ts` gives it: a theme made with `extendTheme`, its line and voice. */
export interface LookSource {
  theme: Theme;
  line: string;
  voice: string;
}

export interface LookFacts {
  id: string;
  name: string;
  base: string;
  line: string;
  voice: string;
  type: string;
  radius: number;
  colors: Record<string, string>;
  preview: string;
}

const COLORS = ['brand-solid', 'brand-tint', 'surface-page', 'text-strong'];
const loaded = new Map<string, { hash: string; looks: Promise<LookSource[]> }>();

function isLook(value: unknown): value is LookSource {
  const look = value as Partial<LookSource> | null;
  const theme = look?.theme as Partial<Theme> | undefined;
  return (
    typeof look?.line === 'string' &&
    typeof look.voice === 'string' &&
    typeof theme?.key === 'string' &&
    typeof theme.label === 'string' &&
    typeof theme.extends === 'string' &&
    Object.hasOwn(themes, theme.extends) &&
    typeof theme.color === 'object'
  );
}

/** `design/looks.ts`'s `looks`, at most three; none when there is no file or it does not load. */
export async function loadLooks(root: string): Promise<LookSource[]> {
  const file = join(root, 'design', 'looks.ts');
  if (!existsSync(file)) return [];
  // The file and the files it imports inside design/: a look kept in a file of its own counts too.
  const hash = themeSources(root, 'looks.ts').hash;
  const earlier = loaded.get(file);
  if (earlier?.hash === hash) return earlier.looks;
  const looks = promisify(execFile)(
    process.execPath,
    [
      ...themeLoaders(),
      '--input-type=module',
      '-e',
      'const { looks } = await import(process.argv[1]); process.stdout.write(JSON.stringify(looks ?? []));',
      `${pathToFileURL(file).href}?v=${hash}`,
    ],
    { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 60_000 },
  )
    .then(({ stdout }) => {
      const list = JSON.parse(stdout) as unknown;
      return Array.isArray(list) ? list.filter(isLook).slice(0, 3) : [];
    })
    .catch(() => []);
  loaded.set(file, { hash, looks });
  return looks;
}

/** What the Brand card shows of one look. */
export function lookFacts({ theme, line, voice }: LookSource): LookFacts {
  const base = themes[theme.extends as keyof typeof themes];
  const light = resolveMode(theme, 'light');
  const fonts = [...new Set([theme.font.display[0], theme.font.body[0]])];
  return {
    id: theme.key,
    name: theme.label,
    base: base.key,
    line,
    voice,
    type: fonts.join(' / '),
    radius: theme.radius['radius-control'],
    colors: Object.fromEntries(
      COLORS.flatMap((name) => (light[name] ? [[name, light[name]]] : [])),
    ),
    preview: JSON.stringify(lookChange(theme, base)),
  };
}

const PICTURE =
  /`([^`\r\n]+?\.(?:png|jpe?g|webp|gif|avif))`|\]\(([^)\s]+?\.(?:png|jpe?g|webp|gif|avif))\)/gi;
const NOTES_ASIDE = /^(?:pictures|skipped|im[aá]genes|omitid[oa]s)\b/i;

/**
 * The study so far, from `design/references.md`: the products captured (each picture's folder
 * names its product, `~/refs/<product>/home-1440.png`), the products skipped (the items under a
 * `## Skipped` heading), and whether the notes on what people expect are written.
 */
export async function readStudy(
  root: string,
): Promise<{ products: string[]; skipped: number; learned: boolean } | undefined> {
  const file = join(root, 'design', 'references.md');
  if (!existsSync(file)) return;
  const text = await readFile(file, 'utf8');
  const products = [
    ...new Set(
      [...text.matchAll(PICTURE)]
        .map(([, quoted, linked]) => basename(dirname(quoted ?? linked ?? '')))
        .filter((name) => name && name !== '.' && name !== '~'),
    ),
  ].slice(0, 40);
  const sections = text.split(/^##\s+/m).slice(1);
  const body = (section: string) => section.split(/\r?\n/).slice(1).join('\n');
  const skippedSection = sections.find((section) => /^(?:skipped|omitid[oa]s)\b/i.test(section));
  const skipped = skippedSection
    ? body(skippedSection)
        .split(/\r?\n/)
        .filter((line) => /^\s*(?:[-*+]|\d+[.)])\s+\S/.test(line)).length
    : 0;
  const learned = sections.some(
    (section) => !NOTES_ASIDE.test(section) && body(section).replace(PICTURE, '').trim() !== '',
  );
  return { products, skipped, learned };
}
