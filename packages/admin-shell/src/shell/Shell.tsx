// The frame around every screen: the rail built from the registered sections, the top bar, and
// for the Owner the banner while any kill switch is off.

import { getAssistantPurpose } from '@buffcore/contracts/automation';
import { useT } from '@buffcore/i18n/react';
import { useRoute } from '@buffcore/sdk/react';
import { Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import { useAdmin, usePrefs } from '../admin-context.ts';
import { AdminFrame, TopBar } from '../components/AdminFrame.tsx';
import { builderSwitches } from '../components/EnvBadge.tsx';
import { ModeToggle } from '../components/ModeToggle.tsx';
import type { RailSection } from '../components/Rail.tsx';
import { canUse, type PlacedScreen } from '../registry.ts';
import { PHONE_BELOW, useNarrow } from '../use-narrow.ts';
import { DevSwitches } from './DevSwitches.tsx';
import { Find } from './Find.tsx';
import { OperatorMenu } from './OperatorMenu.tsx';
import { ShellRail } from './ShellRail.tsx';
import { SWITCHES_SCREEN, SwitchesBanner } from './SwitchesBanner.tsx';
import { useNeedsRole } from './useNeedsRole.ts';

export function Shell({ screens }: { screens: readonly PlacedScreen[] }) {
  const t = useT();
  const { api, product, environment, me } = useAdmin();
  const assistant = useRoute(
    api,
    getAssistantPurpose,
    {},
    {
      enabled: product.features.includes('assistant'),
      retry: false,
    },
  );
  const prefs = usePrefs();
  const narrow = useNarrow(PHONE_BELOW);
  const needsRole = useNeedsRole();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const roles = me.operator?.roles ?? [];

  const sections: RailSection[] = [];
  for (const s of screens) {
    if (s.id === 'assistant.assistant' && !assistant.isSuccess) continue;
    // A screen `GET /v1/me` decides isn't shown to those it isn't for.
    if (s.shown && !s.shown(me)) continue;
    let section = sections.find((x) => x.key === s.section.key);
    if (!section) {
      const { key, label, group } = s.section;
      section = {
        key,
        ...(label ? { title: t(label) } : {}),
        ...(group ? { group: t(group) } : {}),
        items: [],
      };
      sections.push(section);
    }
    (section.items as RailSection['items'][number][]).push({
      id: s.id,
      label: t(s.label),
      icon: s.icon ?? 'layers',
      ...(canUse(roles, s) ? {} : { disabledReason: needsRole(s) }),
    });
  }
  const current = screens.find((s) => s.path === pathname);
  const switches = screens.find((s) => s.id === SWITCHES_SCREEN);
  const openSwitches =
    switches && current !== switches
      ? () => void navigate({ to: switches.path } as never)
      : undefined;
  const go = (id: string) => {
    const target = screens.find((screen) => screen.id === id);
    if (target) {
      if (narrow) prefs.setRailCollapsed(true);
      void navigate({ to: target.path } as never);
    }
  };

  return (
    <AdminFrame
      topBar={
        <TopBar
          product={product.displayName?.trim() || product.name}
          env={environment}
          railCollapsed={prefs.railCollapsed}
          onToggleRail={() => prefs.setRailCollapsed(!prefs.railCollapsed)}
        >
          <Find sections={sections} onGo={go} />
          {builderSwitches(environment) && <DevSwitches />}
          <ModeToggle mode={prefs.mode} onChange={prefs.setMode} />
          <OperatorMenu />
        </TopBar>
      }
      rail={
        <ShellRail
          label={t('admin.rail.label')}
          sections={sections}
          {...(current ? { current: current.id } : {})}
          collapsed={prefs.railCollapsed}
          onClose={() => prefs.setRailCollapsed(true)}
          onGo={go}
        />
      }
    >
      {roles.includes('owner') ? (
        <SwitchesBanner onOpen={openSwitches}>
          <Outlet />
        </SwitchesBanner>
      ) : (
        <Outlet />
      )}
    </AdminFrame>
  );
}
