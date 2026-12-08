// One app scene, bare: only its view with its sample props, in the asked theme, mode and
// language. No shell around it: no sign-in, no API calls, no events.
import type { Scenes } from '@buffcore/config';
import {
  SCENE_LOOK_ATTR,
  SCENE_LOOK_CHANGE,
  SCENE_LOOK_REUSABLE,
} from '@buffcore/contracts/prototype';
import { type Catalog, coreLanguages, createI18n, isRtl } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { DirectionProvider } from '@buffcore/ui';
import { type ComponentType, useLayoutEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import { UnistylesRuntime } from 'react-native-unistyles';
import { shellCatalog } from '../catalog.ts';
import { type AppExtension, extensionCatalogs, extensionLanguages } from '../extensions.ts';
import { shellLanguages } from '../lang/index.ts';
import { useLanguageReady } from '../languages.ts';
import { resolveThemeMode } from '../theme-mode.ts';
import { configuredThemes, setScale, themeName } from '../themes.ts';
import { sceneLookKey } from './scene-look.ts';

export interface SceneOptions {
  /** What `defineScenes` returned: the product's `prototype/scenes.ts`. */
  scenes: Scenes;
  /** The app views the app scenes show, by the name scenes give them. */
  views: Readonly<Record<string, ComponentType<never>>>;
  /** The product's strings. */
  catalogs?: readonly Catalog[];
  /** The installed extensions' app entries (`createAppShell`'s): their screens' strings. */
  extensions?: readonly AppExtension[];
}

/** The scene URL's query (`/_scene?key&theme&mode&locale&scale`); `key` arrives as `scene`. */
export interface SceneProps {
  scene?: string;
  theme?: string;
  mode?: string;
  locale?: string;
  /** The viewer's scale menu (e.g. "1.3"): wins over the scene's own `scale`. */
  scale?: string;
}

function previewScene(own: Scenes['scenes']) {
  const app = own.filter((scene) => !scene.key.startsWith('design-'));
  return (
    app.find((scene) => !['sign-in', 'home', 'settings'].includes(scene.key)) ??
    app.find((scene) => scene.key === 'home') ??
    app[0]
  );
}

/**
 * The component for the app's `/_scene` route. Development only: the route loads it behind
 * `__DEV__`, so production builds leave it and the sample data out.
 */
export function createScene({ scenes, views, catalogs = [], extensions = [] }: SceneOptions) {
  const strings = [...extensionCatalogs(extensions), ...catalogs];
  const languages = [coreLanguages, shellLanguages, ...extensionLanguages(extensions)];
  const own = scenes.scenes.filter((s) => s.surface === 'app');
  const preview = previewScene(own);
  const missing = own.filter((s) => !views[s.view]);
  if (missing.length > 0) {
    const names = missing.map((s) => `"${s.key}" (${s.view})`).join(', ');
    throw new Error(`No app view for the scenes ${names}: add them to createScene's views.`);
  }

  function SceneLook({ props, search }: { props: SceneProps; search: string | undefined }) {
    const { scene: key, theme, mode = 'light', locale = 'en', scale: asked } = props;
    const [themeReady, setThemeReady] = useState(false);
    const translator = useMemo(
      () => createI18n({ catalogs: [shellCatalog, ...strings], pseudo: true, locale }),
      [locale],
    );
    // A language loaded on demand arrives before the scene shows: a snapshot never catches English.
    const languageReady = useLanguageReady(translator, locale, languages);
    const { product, choices } = configuredThemes();
    // A look the Brand step shows (in the address's fragment) draws in the preview slot.
    const lookSlot = useMemo(() => sceneLookKey(), []);
    const look = choices.find((c) => c.key === theme) ?? product;
    const name = themeName(lookSlot ?? look.key, resolveThemeMode(mode, look.modes));
    const dir = isRtl(locale) ? 'rtl' : 'ltr';
    const found = key ? own.find((s) => s.key === key) : preview;
    const View = found && (views[found.view] as ComponentType<object>);
    // The scale the URL asks for, else the scene's own, else 1.
    const scale = Number(asked) > 0 ? Number(asked) : (found?.scale ?? 1);
    // Apply the theme before mounting the view, and before paint on later switches.
    useLayoutEffect(() => {
      if (UnistylesRuntime.themeName !== name) UnistylesRuntime.setTheme(name);
      setThemeReady(true);
    }, [name]);
    useLayoutEffect(() => setScale(scale), [scale]);
    useLayoutEffect(() => {
      if (Platform.OS !== 'web') return;
      document.documentElement.lang = locale;
      document.documentElement.dir = dir;
    }, [locale, dir]);
    const ready = themeReady && languageReady;
    useLayoutEffect(() => {
      if (!ready || Platform.OS !== 'web') return;
      const html = document.documentElement;
      html.setAttribute(SCENE_LOOK_ATTR, search ?? window.location.search);
      // Any view can move in place: the snapshot checks each scene against a fresh load.
      html.setAttribute(SCENE_LOOK_REUSABLE, '');
      return () => {
        html.removeAttribute(SCENE_LOOK_ATTR);
        html.removeAttribute(SCENE_LOOK_REUSABLE);
      };
    }, [ready, search]);
    if (!found || !View)
      throw new Error(
        key
          ? `No app scene "${key}" in prototype/scenes.ts.`
          : 'No app scene to preview in prototype/scenes.ts.',
      );
    if (!ready) return null;
    return (
      <I18nProvider translator={translator}>
        <DirectionProvider dir={dir}>
          <View {...(found.props as object)} />
        </DirectionProvider>
      </I18nProvider>
    );
  }

  return function Scene(props: SceneProps) {
    // The router supplies the initial props (also on native). A browser snapshot moves the URL
    // directly so the router and the rest of the app stay mounted.
    const [search, setSearch] = useState<string>();
    useLayoutEffect(() => {
      if (Platform.OS !== 'web') return;
      const read = () => {
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
        setSearch(window.location.search);
      };
      window.addEventListener(SCENE_LOOK_CHANGE, read);
      return () => window.removeEventListener(SCENE_LOOK_CHANGE, read);
    }, []);
    return (
      <SceneLook
        key={search}
        props={search === undefined ? props : urlProps(search)}
        search={search}
      />
    );
  };
}

function urlProps(search: string): SceneProps {
  const params = new URLSearchParams(search);
  return {
    scene: params.get('key') ?? undefined,
    theme: params.get('theme') ?? undefined,
    mode: params.get('mode') ?? undefined,
    locale: params.get('locale') ?? undefined,
    scale: params.get('scale') ?? undefined,
  };
}
