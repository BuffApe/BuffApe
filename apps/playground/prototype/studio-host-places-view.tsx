import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../../packages/admin-shell/src/components/Banner.tsx';
import { Panel } from '../../../packages/admin-shell/src/components/Panel.tsx';
import { bodyText } from '../../../packages/admin-shell/src/components/styles.ts';
import {
  type HostParts,
  StudioPlaces,
} from '../../../packages/admin-shell/src/workbench/app/places.ts';
import { useDarkMode } from '../../../packages/admin-shell/src/workbench/studio/frame/layout.ts';
import { StudioFrame } from '../../../packages/admin-shell/src/workbench/studio/frame/StudioFrame.tsx';
import { IssuesPage } from '../../../packages/admin-shell/src/workbench/studio/run/IssuesPage.tsx';
import { SetupPage } from '../../../packages/admin-shell/src/workbench/studio/run/SetupPage.tsx';
import type { StudioHostPlacesProps } from './studio-host-places-data.ts';
import { useHostPlaceT } from './studio-host-places-words.ts';

const tap = () => {};

/** Synthetic trusted host nodes; no module loading, routes or host actions. */
export function StudioHostPlaces({
  state,
  page,
  part,
  product,
  setup,
  issues,
  talk,
}: StudioHostPlacesProps) {
  const t = useT();
  const dark = useDarkMode();
  const parts: HostParts | undefined = part
    ? page === 'setup'
      ? { 'setup.end': [{ id: 'billing', draw: () => <BillingPart /> }] }
      : { 'issues.top': [{ id: 'summary', draw: () => <SummaryPart /> }] }
    : undefined;
  return (
    <StudioPlaces
      state={{
        product: { name: product.name, branch: product.branch },
        agents: { file: null, found: [] },
        stack: { state: 'stopped', app: '', admin: '', api: '' },
        runs: {},
        seeds: [],
      }}
      parts={parts}
      page={page}
    >
      <StudioFrame
        product={product}
        level="guide"
        rail={{ form: 'places' }}
        page={page}
        layout={state === 'setup-phone' ? 'narrow' : undefined}
        dark={dark}
        onGo={tap}
        onDark={tap}
        onLevel={tap}
        onPanel={tap}
        onSend={tap}
        agent={{ name: product.agent.name, about: t(`studio.frame.page.${page}`), messages: talk }}
      >
        {page === 'setup' ? <SetupPage setup={setup} /> : <IssuesPage issues={issues} />}
      </StudioFrame>
    </StudioPlaces>
  );
}

function BillingPart() {
  const t = useHostPlaceT();
  return (
    <Panel title={t('host.billing.title')}>
      <p style={{ ...bodyText, margin: 0 }}>{t('host.billing.note')}</p>
    </Panel>
  );
}

function SummaryPart() {
  const t = useHostPlaceT();
  return (
    <Banner tone="info" icon="info">
      {t('host.summary.line')}
    </Banner>
  );
}
