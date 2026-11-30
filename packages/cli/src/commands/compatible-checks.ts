import { resolve } from 'node:path';
import { type Catalog, checkStrings, createI18n, mergeCatalogs } from '@buffcore/i18n';
import {
  type AiDoorProblem,
  aiDoorProblems,
  type ModuleManifest,
  resolveComposition,
} from '@buffcore/server';
import { entityNames, exportNames, type Owned, reachesIn } from './boundaries.ts';
import { en } from './compatible.en.ts';
import es from './compatible.es.json' with { type: 'json' };
import type { ManifestData } from './compatible-data.ts';
import type { Extraction } from './compatible-extract.ts';
import { type Host, snapshotHasTests, type TextSnapshot } from './compatible-snapshot.ts';
import { checkAvailable, LiveValueRequired, withMarks } from './compatible-values.ts';
export const t = createI18n({ catalogs: [{ en, es }] }).forLocale(
  process.env.LANG?.startsWith('es') ? 'es' : 'en',
);
type Verdict =
  | string[]
  | 'not yet'
  | {
      problems: string[];
      doorProblems: AiDoorProblem[];
    };
export interface Subject extends Host {
  dir: string;
  manifest: ModuleManifest;
  text: TextSnapshot;
  trustedSettings?: ModuleManifest['settings'];
  catalogs: Catalog[];
  data: ManifestData;
  extraction: Extraction;
  reviewingUploadAsk?: boolean;
}
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const slash = (path: string) => path.replaceAll('\\', '/');
function contract(s: Subject): Verdict {
  const m = s.manifest;
  if (!m?.key || !m.description) return [t('compatible.manifest')];
  const configured = s.composition?.product.extensions?.[m.key];
  const asked = m.extension && {
    package: m.key,
    ...m.extension,
    places: m.extension.places?.map((p) => p.host),
  };
  const grant = configured
    ? {
        ...configured,
        ...(s.reviewingUploadAsk && asked?.uploads ? { uploads: asked.uploads } : {}),
      }
    : asked;
  const composition = s.composition;
  try {
    const available = checkAvailable(() =>
      withMarks(s.data.marks, () =>
        resolveComposition({
          modules: [...(composition?.modules.filter((other) => other.key !== m.key) ?? []), m],
          ...(composition?.settings
            ? {
                settings: Object.fromEntries(
                  Object.entries(composition.settings).filter(
                    ([key]) =>
                      key !== m.key ||
                      s.data.settings === undefined ||
                      s.trustedSettings !== undefined,
                  ),
                ),
              }
            : {}),
          product: {
            extensions: {
              ...composition?.product.extensions,
              ...(grant ? { [m.key]: grant } : {}),
            },
          },
        }),
      ),
    );
    const problems = availabilityProblems(available);
    if (problems.length) return problems;
    return s.data.settings !== undefined && !s.trustedSettings ? 'not yet' : [];
  } catch (error) {
    return message(error).split('\n');
  }
}
function availabilityProblems(available: ReturnType<typeof checkAvailable>): string[] {
  const problems =
    'error' in available && !(available.error instanceof LiveValueRequired)
      ? message(available.error).split('\n')
      : [];
  problems.push(
    ...available.live.map((value) =>
      t('compatible.liveValue', {
        where: valueLocation(value),
        field: value.registry
          ? valuePath([...value.path.slice(value.entry !== undefined ? 4 : 2), value.field])
          : quoteName(value.field),
      }),
    ),
  );
  return problems;
}
function valueLocation(value: ReturnType<typeof checkAvailable>['live'][number]): string {
  if (value.registry)
    return t(value.entry !== undefined ? 'compatible.live.entry' : 'compatible.live.contribution', {
      package: quoteName(value.package),
      registry: quoteName(value.registry),
      entry: quoteName(value.entry ?? ''),
    });
  return t('compatible.live.path', {
    package: quoteName(value.package),
    path: valuePath(value.path),
  });
}
function quoteName(value: string): string {
  const escaped = value.replace(/["`\\\p{Cc}\u2028\u2029]/gu, (character) =>
    character === '"' || character === '\\'
      ? `\\${character}`
      : `\\u{${character.charCodeAt(0).toString(16)}}`,
  );
  return `\`${escaped}\``;
}
function valuePath(path: (string | number)[]): string {
  const numbers = new Intl.NumberFormat('en', { useGrouping: false });
  const text = path
    .map((part, index) => {
      if (typeof part === 'number') return `[${numbers.format(part)}]`;
      const name = quoteName(part).slice(1, -1);
      return /^[A-Za-z_$][\w$]*$/.test(part) ? `${index ? '.' : ''}${name}` : `["${name}"]`;
    })
    .join('');
  return `\`${text}\``;
}
function boundaries(s: Subject): Verdict {
  const owners = s.owners;
  if (!owners) return 'not yet';
  const dir = slash(s.dir);
  const own: Owned = {
    key: s.manifest.key,
    dir,
    entry: dir,
    tables: (s.manifest.entities ?? []).map((e) => {
      const meta = (e as { meta?: { tableName?: string; className?: string } }).meta;
      return meta?.tableName ?? meta?.className ?? '?';
    }),
    entities: [...s.text.files.values()].flatMap(entityNames),
    exports: [...s.text.files.values()].flatMap(exportNames),
    ...(s.manifest.extension ? { extension: true } : {}),
  };
  const packages = [...owners.packages.filter((p) => p.key !== own.key), own];
  const reaches = [...s.text.files].flatMap(([file, text]) =>
    reachesIn(slash(file), text, packages, (spec) => s.text.resolve(spec, file)),
  );
  reaches.push(
    ...owners.added.filter((p) => {
      const absolute = slash(resolve(owners.repo, p.file));
      return absolute.startsWith(`${dir}/`) || p.file === dir;
    }),
  );
  return reaches.map((p) => `${p.file}:${p.line}: ${p.message}`);
}
async function strings(s: Subject): Promise<Verdict> {
  const locales = s.composition?.product.locales ?? ['en', 'es'];
  const source = [...s.text.files.keys()].some((f) => /\.tsx?$/.test(f));
  const used = s.text.used;
  const catalogs = s.catalogs;
  const merged = mergeCatalogs(catalogs);
  const problems = checkStrings(merged, locales)
    .problems.filter((p) => p.kind !== 'unused')
    .map((p) => `${p.kind} ${p.locale} ${p.key}`);
  for (const key of used) {
    if (key.includes('.') && !(key in (merged.en ?? {})))
      problems.push(t('compatible.missingKey', { key }));
  }
  return problems.length ? problems : source ? [] : 'not yet';
}

export const compatibleChecks: readonly {
  id: string;
  title: string;
  run(s: Subject): Verdict | Promise<Verdict>;
}[] = [
  { id: 'contract', title: t('compatible.contract'), run: contract },
  {
    id: 'doors',
    title: t('compatible.doors'),
    run: (s) => {
      const doorProblems = aiDoorProblems(
        (s.manifest.routes ?? []).map(({ route }) => ({
          key: `${s.manifest.key}.${route.name}`,
          route,
        })),
      );
      return { problems: doorProblems.map((p) => `${p.key}: ${p.problem}`), doorProblems };
    },
  },
  { id: 'boundaries', title: t('compatible.boundaries'), run: boundaries },
  { id: 'data', title: t('compatible.data'), run: () => 'not yet' },
  { id: 'strings', title: t('compatible.strings'), run: strings },
  {
    id: 'tests',
    title: t('compatible.tests'),
    run: (s) => (snapshotHasTests(s.text) ? [] : [t('compatible.testMissing')]),
  },
];
