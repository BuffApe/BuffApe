// createPrototype: the viewer at /prototype and each admin scene alone at /_scene.
import type { PrototypeConfig } from '@buffcore/config';
import { type Catalog, createI18n, loadLanguage, matchLocale } from '@buffcore/i18n';
import { coreCatalog } from '@buffcore/i18n/core';
import { I18nProvider } from '@buffcore/i18n/react';
import { type Theme, themes } from '@buffcore/tokens';
import type { ComponentType, ReactElement } from 'react';
import type { AdminExtension } from '../extensions.ts';
import { adminCatalog } from '../i18n/index.ts';
import en from '../i18n/prototype.en.ts';
import es from '../i18n/prototype.es.json' with { type: 'json' };
import { prototypeLanguages } from './lang/index.ts';
import { type PrototypeScenes, themeChoices } from './model.ts';
import { PageLook } from './PageLook.tsx';
import { isScenePage } from './page.ts';
import { AdminScene } from './scene.tsx';
import { Viewer } from './viewer.tsx';

/** The prototype viewer's own strings. */
export const prototypeCatalog: Catalog = { en, es };

export interface PrototypeOptions {
  /** The product's `buffcore.config.ts`: its `prototype.frame` sizes the desktop scenes. */
  product: { name: string; locales: readonly string[]; prototype?: PrototypeConfig };
  /** What `defineScenes` returned: the product's `prototype/scenes.ts`. */
  scenes: PrototypeScenes;
  /** The admin views the admin scenes show, by the name scenes give them. */
  views: Readonly<Record<string, ComponentType<never>>>;
  /** The product's theme; the scenes' theme, or Neutral, when none. */
  theme?: Theme;
  /** The product's admin strings. */
  catalogs?: readonly Catalog[];
  /** The installed packages' admin entries (`createAdmin`'s): their strings, for their views. */
  extensions?: readonly AdminExtension[];
  /**
   * Where the product's app runs (e.g. http://localhost:4302); its scenes are at `/_scene`. `''`
   * in a static export, whose app scene pages are at the site's root.
   */
  appUrl?: string;
  /**
   * The product has a working prototype home at `<appUrl>/prototype` (PROTOTYPE.md): the viewer
   * opens on it, with the scenes one rail item away. Off by default, so a product made before the
   * home keeps its gallery; the template and the playground pass it.
   */
  home?: boolean;
}

/**
 * The prototype's pages: `/_scene?key&theme&mode&locale` shows one admin scene alone (in a static
 * export, `/prototype/_scene/`); any other path shows the viewer. Takes the console's own options
 * (`createAdmin`'s) plus the scenes.
 */
export function createPrototype(options: PrototypeOptions): () => ReactElement {
  const { product, scenes, views, appUrl } = options;
  const missing = scenes.scenes.filter((s) => s.surface === 'admin' && !views[s.view]);
  if (missing.length > 0) {
    const names = missing.map((s) => `"${s.key}" (${s.view})`).join(', ');
    throw new Error(`No admin view for the scenes ${names}: add them to createPrototype's views.`);
  }
  const theme = options.theme ?? scenes.theme ?? themes.neutral;
  const choices = themeChoices(theme);
  const added = (options.extensions ?? []).flatMap((e) => (e.catalog ? [e.catalog] : []));
  // BuffCore's own strings in every language: a scene opens in any locale at once.
  const catalogs = [
    coreCatalog,
    adminCatalog,
    prototypeCatalog,
    ...added,
    ...(options.catalogs ?? []),
  ];
  const chrome = createI18n({
    catalogs,
    locale: matchLocale(globalThis.navigator?.languages, product.locales),
  });
  // The viewer's own strings in the other languages arrive on demand.
  void loadLanguage(chrome, chrome.instance.language, [prototypeLanguages]);

  return function Prototype() {
    if (isScenePage(globalThis.location.pathname)) {
      return (
        <AdminScene
          scenes={scenes.scenes}
          views={views}
          theme={theme}
          themes={choices}
          catalogs={catalogs}
          search={globalThis.location.search}
        />
      );
    }
    return (
      <I18nProvider translator={chrome}>
        <PageLook theme={theme} locale={chrome.instance.language} />
        <Viewer
          product={product}
          prototype={scenes}
          theme={theme}
          themes={choices}
          {...(appUrl === undefined ? {} : { appUrl })}
          {...(options.home === undefined ? {} : { home: options.home })}
        />
      </I18nProvider>
    );
  };
}
