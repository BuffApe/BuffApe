// Which screens the console places, and where it opens: the chosen home leading the rail, and the
// Overview at `/app` when a package answers the product's root.
import type { T } from '@buffcore/i18n';
import type { AdminOptions } from './admin.tsx';
import { consoleHome, type ProductInfo } from './admin-context.ts';
import { coreSections, overviewSection } from './core-sections.ts';
import { inRailOrder, withExtensions } from './extensions.ts';
import { placeScreens } from './registry.ts';

/** The chosen home leads the rail; Overview remains reachable at `/overview`. */
export function homeScreens(options: AdminOptions, t: T) {
  const section = options.home ? options.sections?.find((s) => s.key === options.home) : undefined;
  const extension = options.home
    ? options.extensions?.find((e) => e.key === options.home)
    : undefined;
  if (section && extension) throw new Error(t('admin.home.ambiguous', { key: options.home }));
  const { sections } = withExtensions(options.sections ?? [], options.extensions ?? []);
  const screens = placeScreens(
    inRailOrder([overviewSection, ...sections], coreSections(options.product)),
  );
  const first = section ?? extension?.sections?.[0];
  if (!first?.items.length) return atHome(screens, options.product);
  return [
    ...screens.filter((s) => s.section === first),
    ...screens
      .filter((s) => s.section !== first)
      .map((s) => (s.id === 'overview.overview' ? { ...s, path: '/overview' as const } : s)),
  ];
}

/** When a package answers the product's root, the screen at `/` opens at `/app` instead. */
function atHome<S extends { path: `/${string}` }>(screens: S[], product: ProductInfo): S[] {
  const home = consoleHome(product);
  return home === '/' ? screens : screens.map((s) => (s.path === '/' ? { ...s, path: home } : s));
}
