// The workspace's left side: Journeys and Screens a tab apart, the sample data's state at the foot.
// On a phone-wide studio the same content is the Journeys sheet.
import { sceneUrl } from '@buffcore/config';
import { useLocale, useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Select } from '../../../components/Select.tsx';
import { Tabs } from '../../../components/Tabs.tsx';
import { pageMode } from '../frame/layout.ts';
import { LeftOut } from './PrototypeLeftOut.tsx';
import type { Left } from './prototype-bridge.ts';
import type { DataState } from './protoView.ts';
import { JourneyList, type JourneyListProps, useRowButton } from './WorkspaceJourneys.tsx';
import { useWorkspace } from './workspace-state.tsx';

export interface WorkspaceLeftProps extends JourneyListProps {
  /** The running app answered: when it plays no journey, the list says so. */
  ready?: boolean;
  left?: readonly Left[];
  data?: DataState;
  dataStates?: readonly DataState[];
  onData?: (data: DataState) => void;
  /** Opens the help for an app whose sign-in needs its own tab. */
  onSignInHelp?: () => void;
}

function Screens() {
  const t = useT();
  const { locale } = useLocale();
  const space = useWorkspace();
  const row = useRowButton();
  const base = space.app === 'app' ? space.setup.appUrl : space.setup.consoleUrl;
  const screens = space.setup.screens?.[space.app] ?? [];
  if (!base || screens.length === 0)
    return <p style={{ margin: 0 }}>{t('studio.workspace.screens.none')}</p>;
  const look = { theme: '', mode: pageMode() ?? 'light', locale };
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid' }}>
      {screens.map((screen) => (
        <li key={screen.scene}>
          <a
            href={sceneUrl(base.replace(/\/+$/, ''), screen.scene, look)}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t('studio.workspace.screens.open', { screen: screen.label })}
            style={{ ...row, color: 'var(--brand-ink)', textDecoration: 'none' }}
          >
            <span translate="no" style={{ minInlineSize: 0, overflowWrap: 'anywhere' }}>
              {screen.label}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export function WorkspaceLeft({
  ready,
  left,
  data,
  dataStates,
  onData,
  onSignInHelp,
  ...journeys
}: WorkspaceLeftProps) {
  const t = useT();
  const [tab, setTab] = useState<'journeys' | 'screens'>('journeys');
  const offered = dataStates ?? [];
  return (
    <div
      data-workspace-left
      style={{
        minBlockSize: 0,
        display: 'grid',
        gridTemplateRows: 'auto minmax(0, 1fr) auto',
        gap: 'var(--space-4)',
      }}
    >
      <Tabs
        label={t('studio.workspace.left')}
        value={tab}
        onChange={setTab}
        tabs={[
          ['journeys', t('studio.workspace.journeys')],
          ['screens', t('studio.workspace.screens')],
        ]}
      />
      {/* The list scrolls inside, so the sample data stays at the foot and the page fits. */}
      <div
        data-workspace-list
        style={{ minBlockSize: 0, overflow: 'auto', display: 'grid', alignContent: 'start' }}
      >
        {tab === 'journeys' ? (
          <div style={{ display: 'grid', gap: 'var(--space-3)' }}>
            {ready && !journeys.groups.some((group) => group.journeys.some((j) => j.key)) && (
              <p style={{ margin: 0 }}>{t('studio.prototype.none')}</p>
            )}
            <JourneyList {...journeys} />
            <LeftOut left={left} />
          </div>
        ) : (
          <Screens />
        )}
      </div>
      <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
        <div title={offered.length ? undefined : t('simple.data.unavailable')}>
          <Select
            label={t('studio.workspace.data')}
            size="sm"
            value={data && offered.includes(data) ? data : (offered[0] ?? 'full')}
            disabled={!onData || offered.length === 0}
            onChange={(value) => onData?.(value as DataState)}
            options={(offered.length ? offered : (['full'] as const)).map((state) => ({
              value: state,
              label: t(`simple.data.${state}`),
            }))}
          />
        </div>
        {onSignInHelp && (
          <Button
            variant="ghost"
            icon="circle-help"
            onClick={onSignInHelp}
            style={{ justifySelf: 'start' }}
          >
            {t('simple.options.signin')}
          </Button>
        )}
      </div>
    </div>
  );
}
