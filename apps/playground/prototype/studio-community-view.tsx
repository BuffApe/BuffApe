// Draft C1: every studio piece of the community loop, drawn in the real studio frame. The top bar's
// parts go in its `top.end` place, the home's security line in `top.below`; the sheets open over the
// Agents page. Nothing is wired: taps do nothing.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Banner } from '../../../packages/admin-shell/src/components/Banner.tsx';
import { Button } from '../../../packages/admin-shell/src/components/Button.tsx';
import { bodyText } from '../../../packages/admin-shell/src/components/styles.ts';
import {
  type HostParts,
  StudioPlaces,
} from '../../../packages/admin-shell/src/workbench/app/places.ts';
import { useDarkMode } from '../../../packages/admin-shell/src/workbench/studio/frame/layout.ts';
import { StudioFrame } from '../../../packages/admin-shell/src/workbench/studio/frame/StudioFrame.tsx';
import { AgentsPage } from '../../../packages/admin-shell/src/workbench/studio/loop/AgentsPage.tsx';
import type { StudioCommunityProps } from './studio-community-data.ts';
import { NewsSheet } from './studio-community-news.tsx';
import { type ReportMoment, ReportSheet } from './studio-community-report.tsx';
import { type CommunityTop, CommunityTopParts } from './studio-community-top.tsx';
import { UsageAsk, UsagePage } from './studio-community-usage.tsx';
import { useCommunityT } from './studio-community-words.ts';

const tap = () => {};

const PANELS: Partial<Record<StudioCommunityProps['moment'], CommunityTop['panel']>> = {
  'heart-both': { star: true, letter: 'ask' },
  'heart-star': { star: true, letter: 'done' },
  'heart-letter': { star: false, letter: 'ask' },
  'heart-email': { star: false, letter: 'sent' },
};

export function StudioCommunity(props: StudioCommunityProps) {
  const { moment, phone, email } = props;
  const t = useT();
  const dark = useDarkMode();
  const security = moment === 'top-security' || moment === 'home-security';
  const chip =
    moment === 'top-dot' || moment.startsWith('heart') || moment === 'news-now'
      ? undefined
      : security || moment === 'news-security'
        ? 'security'
        : 'new';
  const top = (
    <CommunityTopParts
      chip={chip}
      dot={moment === 'top-dot'}
      panel={PANELS[moment]}
      email={email}
      phone={phone}
    />
  );
  const parts: HostParts = {
    'top.end': [{ id: 'community', draw: () => top }],
    ...(moment === 'home-security' && {
      'top.below': [{ id: 'security', draw: () => <SecurityLine {...props} /> }],
    }),
  };
  const stuck = moment === 'error-stuck';
  return (
    <StudioPlaces
      state={{
        product: props.studio.product,
        agents: { file: null, found: [] },
        stack: { state: 'stopped', app: '', admin: '', api: '' },
        runs: {},
        seeds: [],
      }}
      parts={parts}
      page="agents"
    >
      <StudioFrame
        product={props.studio.product}
        level="guide"
        rail={{ form: 'places' }}
        page="agents"
        layout={phone ? 'narrow' : undefined}
        dark={dark}
        onGo={tap}
        onDark={tap}
        onLevel={tap}
        onPanel={tap}
        onSend={tap}
        panelOpen={!stuck}
        agent={{ name: props.agent, about: t('studio.frame.page.agents'), messages: [] }}
      >
        {stuck ? (
          <StuckDraft agent={props.agent} stuck={props.report.stuck} />
        ) : (
          <AgentsPage sample={props.studio} onSet={tap} onTab={tap} onAction={tap} onHelp={tap} />
        )}
      </StudioFrame>
      <Overlay {...props} />
    </StudioPlaces>
  );
}

function Overlay(props: StudioCommunityProps) {
  const { moment } = props;
  if (moment.startsWith('news-')) {
    return (
      <NewsSheet {...props} security={moment === 'news-security'} now={moment === 'news-now'} />
    );
  }
  if (moment === 'usage-ask') return <UsageAsk events={props.events} />;
  if (moment === 'usage-data') return <UsagePage events={props.events} phone={props.phone} />;
  if (moment.startsWith('report-')) {
    return (
      <ReportSheet
        moment={moment.slice('report-'.length) as ReportMoment}
        report={props.report}
        agent={props.agent}
        email={props.email}
      />
    );
  }
  return null;
}

/** The home's one line for a security release, under the top bar. */
function SecurityLine({ name, latest }: StudioCommunityProps) {
  const t = useCommunityT();
  return (
    <div style={{ padding: 'var(--space-2) var(--space-4)' }}>
      <Banner
        tone="attention"
        icon="shield-check"
        action={
          <Button size="sm" variant="secondary" onClick={tap}>
            {t('community.home.open')}
          </Button>
        }
      >
        {t('community.home.security', { name, version: latest })}
      </Banner>
    </div>
  );
}

/**
 * The stuck turn as the panel draws it (StuckTurn.tsx), with C9's "Report this" added. Drawn in the
 * page so the drawing doesn't change the shipped component before the owner's review.
 */
function StuckDraft({ agent, stuck }: { agent: string; stuck: string }) {
  const t = useT();
  const c = useCommunityT();
  const line = (children: ReactNode) => <p style={{ ...bodyText, margin: 0 }}>{children}</p>;
  return (
    <div style={{ padding: 'var(--space-5)', maxInlineSize: 'calc(var(--width-page) * 0.5)' }}>
      <Banner
        tone="attention"
        icon="circle-help"
        title={t('studio.frame.turn.stuck.title', { agent })}
      >
        {line(stuck)}
        {line(t('studio.frame.turn.stuck.why'))}
        {line(t('studio.frame.turn.stuck.do', { agent }))}
        {line(t('studio.frame.turn.stuck.what'))}
        <span style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
          <Button size="sm" variant="secondary" onClick={tap}>
            {t('studio.frame.turn.stuck.clear')}
          </Button>
          <Button size="sm" variant="ghost" onClick={tap}>
            {t('studio.frame.turn.stuck.wait')}
          </Button>
          <Button size="sm" variant="ghost" icon="flag" onClick={tap}>
            {c('community.report.this')}
          </Button>
        </span>
      </Banner>
    </div>
  );
}
