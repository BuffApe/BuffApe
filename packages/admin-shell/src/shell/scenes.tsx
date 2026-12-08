// The console's frame for prototype scenes (v0.7.3): the rail with its groups (open, folded, on a
// phone), and the operator menu open with the Owner's alerts. Development only: exported through
// `@buffcore/admin-shell/prototype`.
import { useLocale, useT } from '@buffcore/i18n/react';
import { themes } from '@buffcore/tokens';
import { useState } from 'react';
import { type Mode, type Prefs, PrefsContext, railStartsCollapsed } from '../admin-context.ts';
import { AdminFrame, TopBar } from '../components/AdminFrame.tsx';
import { IconButton } from '../components/IconButton.tsx';
import type { IconName } from '../components/icons.ts';
import { ModeToggle } from '../components/ModeToggle.tsx';
import { Page } from '../components/Page.tsx';
import type { RailSection } from '../components/Rail.tsx';
import { useRoleLabel } from '../hooks.ts';
import type { PagesState } from '../push/usePages.ts';
import { PHONE_BELOW, useNarrow } from '../use-narrow.ts';
import { AlertsRow, type AlertsRowProps } from './AlertsRow.tsx';
import { DevSwitches } from './DevSwitches.tsx';
import { FindDialog } from './FindDialog.tsx';
import { OperatorMenuView } from './OperatorMenuView.tsx';
import { PagesRow } from './PagesRow.tsx';
import { ShellRail } from './ShellRail.tsx';

/** In a scene, the buttons do nothing. */
const noop = () => {};

/**
 * A rail section as a scene gives it: labels, titles and groups are catalog keys, or plain words
 * (an extension's, made up), which `t()` gives back as they are.
 */
export interface SceneRailSection {
  key: string;
  title?: string;
  group?: string;
  items: readonly { id: string; label: string; icon: IconName }[];
}

export interface RailSceneProps {
  product: string;
  sections: readonly SceneRailSection[];
  current: string;
  collapsed?: boolean;
  /** The local page picker open over this rail, at the scene's own width. */
  findOpen?: boolean;
}

/** The console with the rail grouped, on the current screen's page. */
export function RailScene({
  product,
  sections,
  current,
  collapsed: supplied,
  findOpen,
}: RailSceneProps) {
  const t = useT();
  const narrow = useNarrow(PHONE_BELOW);
  const [initialCollapsed] = useState(() => railStartsCollapsed(null, narrow));
  const collapsed = supplied ?? initialCollapsed;
  const page = sections.flatMap((s) => s.items).find((i) => i.id === current);
  const railSections: RailSection[] = sections.map((s) => ({
    key: s.key,
    ...(s.title ? { title: t(s.title) } : {}),
    ...(s.group ? { group: t(s.group) } : {}),
    items: s.items.map((i) => ({ ...i, label: t(i.label) })),
  }));
  return (
    <AdminFrame
      topBar={
        <TopBar product={product} env="production" railCollapsed={collapsed} onToggleRail={noop}>
          <IconButton icon="search" label={t('admin.find.open')} onClick={noop} />
        </TopBar>
      }
      rail={
        <ShellRail
          label={t('admin.rail.label')}
          current={current}
          collapsed={collapsed}
          onGo={noop}
          onClose={noop}
          sections={railSections}
        />
      }
    >
      <Page title={page ? t(page.label) : ''} audit={false} />
      {findOpen && <FindDialog sections={railSections} onGo={noop} onClose={noop} />}
    </AdminFrame>
  );
}

export interface OperatorMenuSceneProps {
  product: string;
  name: string;
  email: string;
  roles: readonly string[];
  mode: Mode;
  alerts: Omit<AlertsRowProps, 'onUrgent' | 'onDigest'>;
  /** Where pages and urgent pushes come now. */
  pages: PagesState;
  /** The bar as a developer sees it: the theme and language switches and the light/dark toggle. */
  controls?: boolean;
  /** The language select under Display, with this language chosen (S11's prototype). */
  language?: string;
}

/** The operator menu open on an Owner: their alerts above pages on this device. */
export function OperatorMenuScene({
  product,
  alerts,
  pages,
  controls = false,
  language,
  ...me
}: OperatorMenuSceneProps) {
  const t = useT();
  const roleLabel = useRoleLabel();
  const { locale } = useLocale();
  // The switches read the console's settings: here, the starter themes and the pseudo-locales.
  const prefs: Prefs = {
    mode: me.mode,
    setMode: noop,
    locale,
    setLocale: noop,
    locales: [...new Set([locale, 'en', 'en-XA', 'ar-XB'])],
    theme: themes.neutral,
    setTheme: noop,
    themes: [themes.neutral, themes.soft],
    railCollapsed: true,
    setRailCollapsed: noop,
  };
  const fake = {
    state: pages,
    sync: async () => pages,
    turnOn: async () => pages,
    forget: async () => {},
  };
  return (
    <PrefsContext.Provider value={prefs}>
      <AdminFrame
        topBar={
          <TopBar product={product} env="production" railCollapsed onToggleRail={noop}>
            {controls && <DevSwitches />}
            {controls && <ModeToggle mode={me.mode} onChange={noop} />}
            <OperatorMenuView
              {...me}
              roles={me.roles.map(roleLabel)}
              open
              language={language === undefined ? undefined : { value: language, onChange: noop }}
              onToggle={noop}
              onMode={noop}
              onSignOut={noop}
            >
              <AlertsRow {...alerts} onUrgent={noop} onDigest={noop} />
              <PagesRow pages={fake} />
            </OperatorMenuView>
          </TopBar>
        }
      >
        <Page title={t('admin.rail.status')} audit={false} />
      </AdminFrame>
    </PrefsContext.Provider>
  );
}
