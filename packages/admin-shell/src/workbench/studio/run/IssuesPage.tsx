// Issues: what the running app captured on staging and production, read from each server, and what
// the person decides about each: a fix change, a plan revision, or letting it go. The workbench
// keeps none of it; the errors module, the feedback extension and the inbox do.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { DataList } from '../../../components/DataList.tsx';
import { Page } from '../../../components/Page.tsx';
import { Tabs } from '../../../components/Tabs.tsx';
import { Place } from '../frame/Place.tsx';
import { D, Stack, small } from '../work/parts.tsx';
import { IssueDetail, KIND_TONE, STATE_TONE } from './IssueDetail.tsx';
import type { Issue, IssuesSample } from './types.ts';

const TAB_STATES = {
  needs: ['new', 'back'],
  fixing: ['planned'],
  done: ['gone', 'ignored'],
} as const;

function IssueCard({ i }: { i: Issue }) {
  const t = useT();
  return (
    <span style={{ display: 'grid', gap: 'var(--space-1)' }}>
      <span style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
        <Badge tone={KIND_TONE[i.kind]}>{t(`studio.later.iss.kind.${i.kind}`)}</Badge>
        <Badge tone={STATE_TONE[i.state]}>{t(`studio.later.iss.state.${i.state}`)}</Badge>
      </span>
      <strong>
        <D>{i.title}</D>
      </strong>
      <span style={small}>
        {t(`studio.later.iss.server.${i.server}`)} · <D>{i.where}</D>
      </span>
    </span>
  );
}

function IssueList({ shown, selected }: { shown: readonly Issue[]; selected?: string }) {
  const t = useT();
  return (
    <DataList
      label={t('studio.frame.page.issues')}
      selected={selected}
      cols={[{ k: t('studio.later.iss.col.issue'), w: 'minmax(0,1fr)' }]}
      rows={shown.map((i) => ({
        id: i.id,
        cells: [{ v: i.title, el: <IssueCard i={i} /> }],
      }))}
      empty={t('studio.later.iss.none')}
    />
  );
}

export function IssuesPage({ issues }: { issues: IssuesSample }) {
  const t = useT();
  const states: readonly string[] = TAB_STATES[issues.tab];
  const shown = issues.list.filter((i) => states.includes(i.state));
  const sel = issues.list.find((i) => i.id === issues.selected) ?? shown[0];
  const tab = (id: keyof typeof TAB_STATES) =>
    [id, `${t(`studio.later.iss.tab.${id}`)} · ${issues.counts[id]}`] as const;
  return (
    <Page
      crumbs={[t('studio.frame.page.issues')]}
      title={t('studio.later.iss.title')}
      sub={t('studio.later.iss.lead')}
      actions={
        <Button variant="secondary" size="sm" icon="layers">
          {t('studio.later.iss.servers')}
        </Button>
      }
    >
      <Stack gap="var(--space-4)">
        <span style={small}>
          {issues.auto ? t('studio.later.iss.autoOn') : t('studio.later.iss.autoOff')}{' '}
          {t('studio.later.iss.releaseYours')}
        </span>
        <Banner tone="info" icon="lock">
          {t('studio.later.iss.words')}
        </Banner>
        <Place id="issues.top" />
        <Tabs
          label={t('studio.frame.page.issues')}
          value={issues.tab}
          onChange={() => {}}
          tabs={[tab('needs'), tab('fixing'), tab('done')]}
        />
        <div
          style={{
            display: 'grid',
            gap: 'var(--space-4)',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(24rem,100%), 1fr))',
            alignItems: 'start',
          }}
        >
          <IssueList shown={shown} selected={sel?.id} />
          {sel && <IssueDetail issue={sel} host={issues.host} />}
        </div>
      </Stack>
    </Page>
  );
}
