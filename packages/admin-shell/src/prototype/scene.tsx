// One admin scene at /_scene?key&theme&mode&locale: only its view, with its sample props, in the
// asked theme, mode and language. No sign-in and no API calls: the view gets everything as props.
import { SCENE_LOOK_CHANGE } from '@buffcore/contracts/prototype';
import { type Catalog, createI18n } from '@buffcore/i18n';
import { I18nProvider, useT } from '@buffcore/i18n/react';
import type { Theme } from '@buffcore/tokens';
import { type ComponentType, useLayoutEffect, useMemo, useState } from 'react';
import { EmptyState } from '../components/states.tsx';
import type { PrototypeScene } from './model.ts';
import { PageLook } from './PageLook.tsx';
import { SceneBoundary } from './SceneBoundary.tsx';
import { ReadySignal, SceneSignal } from './SceneSignal.tsx';

export interface AdminSceneProps {
  scenes: readonly PrototypeScene[];
  /** The admin views, by the name scenes give them. */
  views: Readonly<Record<string, ComponentType<never>>>;
  /** The product's theme, used when the page asks for none. */
  theme: Theme;
  themes: readonly Theme[];
  catalogs: readonly Catalog[];
  /** The page's query: `?key&theme&mode&locale`. */
  search: string;
}

function Missing({ sceneKey }: { sceneKey: string }) {
  const t = useT();
  return <EmptyState icon="circle-help" title={t('admin.prototype.missing', { key: sceneKey })} />;
}

export function AdminScene(props: AdminSceneProps) {
  const [moved, setMoved] = useState<string>();
  useLayoutEffect(() => {
    const read = () => {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      setMoved(window.location.search);
    };
    window.addEventListener(SCENE_LOOK_CHANGE, read);
    return () => window.removeEventListener(SCENE_LOOK_CHANGE, read);
  }, []);
  // Only a move in place draws the look afresh, as a full load would. The router's own changes keep
  // the page mounted and remount the view when the scene changes: remounting the whole look there
  // made every scene the studio or a check steps through about 80 ms slower.
  return <SceneLook {...props} key={moved} search={moved ?? props.search} />;
}

function SceneLook({ scenes, views, theme, themes, catalogs, search }: AdminSceneProps) {
  const params = new URLSearchParams(search);
  const key = params.get('key') ?? '';
  const locale = params.get('locale') ?? 'en';
  const translator = useMemo(
    () => createI18n({ catalogs, pseudo: true, locale }),
    [catalogs, locale],
  );
  const look = themes.find((th) => th.key === params.get('theme')) ?? theme;
  const scene = scenes.find((s) => s.surface === 'admin' && s.key === key);
  const View = scene && (views[scene.view] as ComponentType<object> | undefined);
  return (
    <I18nProvider translator={translator}>
      <PageLook theme={look} mode={params.get('mode') ?? undefined} locale={locale}>
        <div style={{ height: '100dvh' }}>
          {scene && View ? (
            <SceneBoundary key={key} sceneKey={key}>
              <View {...(scene.props as object)} />
              <ReadySignal sceneKey={key} search={search} />
            </SceneBoundary>
          ) : (
            <>
              <Missing sceneKey={key} />
              <SceneSignal sceneKey={key} status="missing" />
            </>
          )}
        </div>
      </PageLook>
    </I18nProvider>
  );
}
