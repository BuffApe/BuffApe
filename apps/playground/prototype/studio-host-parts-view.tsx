import { useLocale, useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Chip } from '../../../packages/admin-shell/src/components/Chip.tsx';
import { Meter } from '../../../packages/admin-shell/src/components/Meter.tsx';
import { Panel } from '../../../packages/admin-shell/src/components/Panel.tsx';
import { Loading } from '../../../packages/admin-shell/src/components/states.tsx';
import { bodyText, captionText } from '../../../packages/admin-shell/src/components/styles.ts';
import { HostPartFailed } from '../../../packages/admin-shell/src/workbench/app/host-parts.tsx';
import {
  type HostParts,
  StudioPlaces,
} from '../../../packages/admin-shell/src/workbench/app/places.ts';
import { useDarkMode } from '../../../packages/admin-shell/src/workbench/studio/frame/layout.ts';
import { StudioFrame } from '../../../packages/admin-shell/src/workbench/studio/frame/StudioFrame.tsx';
import { AgentsPage } from '../../../packages/admin-shell/src/workbench/studio/loop/AgentsPage.tsx';
import type { StudioHostMoreProps } from './studio-host-more-data.ts';
import { StudioHostMore } from './studio-host-more-view.tsx';
import type { StudioHostPartsProps } from './studio-host-parts-data.ts';
import { useHostPartT } from './studio-host-parts-words.ts';
import type { StudioHostPlacesProps } from './studio-host-places-data.ts';
import { StudioHostPlaces } from './studio-host-places-view.tsx';

const tap = () => {};

/**
 * One view draws every host-part scene, the places in the shell and the ones at the end of Setup
 * and above Issues: a separate view per scene family would make the scene list's types too large.
 */
export function StudioHostParts(
  props: StudioHostPartsProps | StudioHostPlacesProps | StudioHostMoreProps,
) {
  if ('moment' in props) return <StudioHostMore {...props} />;
  return 'page' in props ? <StudioHostPlaces {...props} /> : <ShellParts {...props} />;
}

/** Synthetic trusted host nodes; no module loading, routes or host actions. */
function ShellParts({ state, sample, usage, viewer }: StudioHostPartsProps) {
  const t = useT();
  const hostT = useHostPartT();
  const dark = useDarkMode();
  const nodes: Partial<Record<'top.end' | 'agents.end' | 'top.below', ReactNode>> | undefined =
    state === 'absent'
      ? undefined
      : {
          'top.end': state !== 'phone' && <MachinePart />,
          'agents.end':
            state === 'loading' ? (
              <Loading />
            ) : state === 'failed' ? (
              <HostPartFailed name={hostT('host.agents.title')} />
            ) : (
              <AgentsPart />
            ),
          'top.below': state !== 'phone' && <UsagePart {...usage} />,
        };
  return (
    <StudioPlaces
      state={{
        viewer,
        product: { name: sample.product.name, branch: sample.product.branch },
        agents: { file: null, found: [] },
        stack: { state: 'stopped', app: '', admin: '', api: '' },
        runs: {},
        seeds: [],
      }}
      parts={
        nodes
          ? (Object.fromEntries(
              Object.entries(nodes)
                .filter(([, node]) => node !== false)
                .map(([place, node]) => [place, [{ id: place, draw: () => node }]]),
            ) as HostParts)
          : undefined
      }
      page="agents"
    >
      <StudioFrame
        product={sample.product}
        level="guide"
        rail={{ form: 'places' }}
        reviewer={state === 'limited' ? viewer.name : undefined}
        page="agents"
        layout={state === 'phone' ? 'narrow' : undefined}
        dark={dark}
        onGo={tap}
        onDark={tap}
        onLevel={tap}
        onPanel={tap}
        onSend={tap}
        agent={{
          name: sample.product.agent.name,
          about: t('studio.frame.page.agents'),
          messages: [],
        }}
      >
        <AgentsPage sample={sample} onSet={tap} onTab={tap} onAction={tap} onHelp={tap} />
      </StudioFrame>
    </StudioPlaces>
  );
}

function MachinePart() {
  const t = useHostPartT();
  return (
    <Chip icon="circle-check" tone="brand">
      {t('host.machine.ready')}
    </Chip>
  );
}

function AgentsPart() {
  const t = useHostPartT();
  return (
    <Panel title={t('host.agents.title')}>
      <p style={{ ...bodyText, margin: 0 }}>{t('host.agents.note')}</p>
    </Panel>
  );
}

function UsagePart({ remaining, limit }: StudioHostPartsProps['usage']) {
  const t = useHostPartT();
  const { locale } = useLocale();
  const number = new Intl.NumberFormat(locale);
  const label = t('host.usage.remaining', {
    remaining: number.format(remaining),
    limit: number.format(limit),
  });
  return (
    <section
      aria-label={t('host.usage.title')}
      style={{
        display: 'grid',
        gap: 'var(--space-2)',
        padding: 'var(--space-3) var(--space-4)',
        background: 'var(--surface-page)',
        borderBlockEnd: 'var(--border-width-hairline) solid var(--border-hairline)',
      }}
    >
      <span style={captionText}>{label}</span>
      <Meter value={remaining} max={limit} label={label} tone="attention" />
    </section>
  );
}
