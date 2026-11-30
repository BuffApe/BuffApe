// One issue, read from the server it happened on: what failed or what people wrote, the agent's read
// of it and what the person decides. Customers' words reach a coding agent only when the person
// passes them on, item by item.
import { formatNumber } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { KV } from '../../../components/KV.tsx';
import { Panel } from '../../../components/Panel.tsx';
import {
  D,
  Eyebrow,
  Foot,
  muted,
  Row,
  Seal,
  Stack,
  small,
  strong,
  useTx,
  useWhen,
} from '../work/parts.tsx';
import { Failed, Words } from './IssueEvidence.tsx';
import { Series } from './LiveApp.tsx';
import type { Issue } from './types.ts';

const KIND_ICON = {
  error: 'circle-alert',
  feedback: 'message-square',
  report: 'users',
  deploy: 'tag',
  unusual: 'triangle-alert',
  server: 'layers',
} as const;
export const KIND_TONE = {
  error: 'error',
  feedback: 'brand',
  report: 'attention',
  deploy: 'neutral',
  unusual: 'attention',
  server: 'attention',
} as const;
export const STATE_TONE = {
  new: 'brand',
  back: 'error',
  planned: 'neutral',
  gone: 'success',
  ignored: 'neutral',
} as const;

function Fix({ issue }: { issue: Issue }) {
  const t = useT();
  const tx = useTx();
  const id = issue.change ?? '';
  switch (issue.decide) {
    case 'fix':
      return (
        <Row>
          <Button icon="plus">{t('studio.later.iss.makeFix')}</Button>
          <Button variant="secondary" iconEnd="chevron-down">
            {t('studio.later.iss.addTo')}
          </Button>
          <Button variant="ghost">{t('studio.later.iss.letGo')}</Button>
        </Row>
      );
    case 'revise':
      return (
        <Row>
          <Button icon="list-checks">{t('studio.later.iss.revise')}</Button>
          <Button variant="ghost">{tx('studio.later.iss.leave', { id })}</Button>
        </Row>
      );
    case 'reopen':
      return (
        <Stack gap="var(--space-2)">
          <Row>
            <Button icon="rotate-ccw">{tx('studio.later.iss.reopen', { id })}</Button>
            <Button variant="ghost">{t('studio.later.iss.letGo')}</Button>
          </Row>
          <span style={small}>
            {tx('studio.later.iss.backLine', { id }, { v: issue.fixedIn ?? '' })}
          </span>
        </Stack>
      );
    case 'hotfix':
      return (
        <Row>
          <Button icon="undo-2">{t('studio.later.iss.goBack', { v: issue.fixedIn ?? '' })}</Button>
          <Seal />
          <Button variant="secondary">{tx('studio.later.iss.hotfix', { id })}</Button>
        </Row>
      );
    default:
      return <Reboot />;
  }
}

function Reboot() {
  const t = useT();
  return (
    <Stack gap="var(--space-2)">
      <Row>
        <Button icon="power">{t('studio.later.srv.reboot')}</Button>
        <Seal>{t('studio.later.srv.yours')}</Seal>
        <Button variant="ghost">{t('studio.later.iss.seeServer')}</Button>
        <Button variant="ghost">{t('studio.later.iss.letGo')}</Button>
      </Row>
      <span style={small}>{t('studio.later.iss.rebootFoot')}</span>
    </Stack>
  );
}

function Settled({ issue }: { issue: Issue }) {
  const t = useT();
  const tx = useTx();
  const id = issue.change ?? '';
  if (issue.decide === 'planned') {
    return (
      <Banner tone="info" icon="list-checks" title={tx('studio.later.iss.planned', { id })}>
        {t('studio.later.iss.plannedLine')}
      </Banner>
    );
  }
  if (issue.decide === 'gone') {
    return (
      <Banner
        tone="success"
        title={tx('studio.later.iss.fixedIn', { id }, { v: issue.fixedIn ?? '' })}
      >
        {t('studio.later.iss.goneLine')}
      </Banner>
    );
  }
  return (
    <Banner tone="info" title={t('studio.later.iss.letGone')}>
      <D>{issue.ignored ?? ''}</D> {t('studio.later.iss.comesBack')}
    </Banner>
  );
}

function Decide({ issue }: { issue: Issue }) {
  const settled = ['planned', 'gone', 'ignored'].includes(issue.decide);
  return settled ? <Settled issue={issue} /> : <Fix issue={issue} />;
}

function AgentRead({ issue }: { issue: Issue }) {
  const t = useT();
  const tx = useTx();
  return (
    <section
      style={{
        display: 'grid',
        gap: 'var(--space-1)',
        padding: 'var(--space-3)',
        background: 'var(--brand-tint)',
        borderRadius: 'var(--radius-control)',
      }}
    >
      <Row>
        <Icon name="sparkles" size="var(--icon-sm)" />
        <strong style={strong}>{tx('studio.later.iss.read', { agent: issue.readBy ?? '' })}</strong>
      </Row>
      <span style={{ ...muted, color: 'var(--text-body)' }}>
        <D>{issue.read}</D>
      </span>
      {issue.words && <span style={small}>{t('studio.later.iss.readBasis')}</span>}
    </section>
  );
}

function Heading({ issue }: { issue: Issue }) {
  const t = useT();
  const when = useWhen();
  const { locale } = useLocale();
  const stats: [string, string][] = [
    [t('studio.later.iss.stat.people'), formatNumber(locale, issue.people ?? 0)],
    [t('studio.later.iss.stat.times'), formatNumber(locale, issue.times ?? 0)],
    [t('studio.later.iss.stat.first'), when.any(issue.first)],
    [t('studio.later.iss.stat.last'), when.time(issue.last)],
  ];
  return (
    <>
      <h2
        style={{
          margin: 0,
          fontFamily: 'var(--font-display)',
          fontSize: 'var(--font-size-heading-3)',
          color: 'var(--text-strong)',
        }}
      >
        <D>{issue.title}</D>
      </h2>
      <KV items={stats} cols={2} />
    </>
  );
}

export function IssueDetail({ issue, host }: { issue: Issue; host: string }) {
  const t = useT();
  const tx = useTx();
  return (
    <Panel
      title={
        <Row>
          <Badge tone={KIND_TONE[issue.kind]} icon={KIND_ICON[issue.kind]}>
            {t(`studio.later.iss.kind.${issue.kind}`)}
          </Badge>
          <Badge>{t(`studio.later.iss.server.${issue.server}`)}</Badge>
          <span style={small}>
            <D>{issue.where}</D>
          </span>
        </Row>
      }
      action={
        <Badge tone={STATE_TONE[issue.state]}>{t(`studio.later.iss.state.${issue.state}`)}</Badge>
      }
    >
      <Heading issue={issue} />
      {issue.caught && (
        <Banner tone="attention" icon="eye">
          <D>{issue.caught}</D>
        </Banner>
      )}
      {issue.series && (
        <Stack gap="var(--space-2)">
          <Eyebrow>{t('studio.later.iss.day')}</Eyebrow>
          <Series series={issue.series} />
          <span style={small}>{t('studio.later.iss.rollup')}</span>
        </Stack>
      )}
      {issue.words && <Words issue={issue} />}
      {issue.failed && <Failed issue={issue} />}
      {issue.read && <AgentRead issue={issue} />}
      <Decide issue={issue} />
      <Foot>{tx('studio.later.iss.readFrom', { host })}</Foot>
    </Panel>
  );
}
