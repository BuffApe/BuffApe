import { pathToFileURL } from 'node:url';
import { type Catalog, mergeCatalogs } from '@buffcore/i18n';
import type { CatalogFile, CatalogPlan } from './compatible-catalog-plan.ts';

async function load(file: CatalogFile): Promise<Catalog> {
  const loaded = await import(pathToFileURL(file.file).href);
  return { en: loaded.default ?? loaded.en, ...file.locales };
}

/** Only English modules execute here; all text inputs were captured by the parent. */
export async function extractCatalogs(
  manifest: { catalog?: Catalog },
  plan: CatalogPlan,
): Promise<Catalog[]> {
  const catalogs: Catalog[] = [manifest.catalog ?? { en: {} }];
  for (const file of plan.own) catalogs.push(await load(file));
  const defined = mergeCatalogs(catalogs).en ?? {};
  for (const file of plan.dependencies) {
    const needed = plan.used.filter((key) => !(key in defined) && file.keys.includes(key));
    if (!needed.length) continue;
    const catalog = await load(file);
    catalogs.push(
      Object.fromEntries(
        Object.entries(catalog).map(([locale, messages]) => [
          locale,
          Object.fromEntries(
            needed.filter((key) => key in messages).map((key) => [key, messages[key]]),
          ),
        ]),
      ) as Catalog,
    );
  }
  return catalogs;
}
