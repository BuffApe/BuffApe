// The showcase of the console's frame: the top bar and rail around a page, the page with every
// part, the rail open and collapsed, and the action bar.
import { useT } from '@buffcore/i18n/react';
import { ActionBar } from '../components/ActionBar.tsx';
import { AdminFrame, TopBar } from '../components/AdminFrame.tsx';
import { Button } from '../components/Button.tsx';
import { IconButton } from '../components/IconButton.tsx';
import { Page } from '../components/Page.tsx';
import { Panel } from '../components/Panel.tsx';
import { Rail, type RailSection } from '../components/Rail.tsx';
import { Board, State, tap } from './board.tsx';

function useSections(): RailSection[] {
  const t = useT();
  return [
    {
      key: 'work',
      title: t('admin.showcase.sample.work'),
      items: [
        { id: 'overview', label: t('admin.showcase.sample.overview'), icon: 'layers' },
        { id: 'people', label: t('admin.showcase.sample.people'), icon: 'users' },
        {
          id: 'later',
          label: t('admin.showcase.sample.later'),
          icon: 'clock',
          disabledReason: t('admin.showcase.sample.offHelp'),
        },
      ],
    },
    {
      key: 'settings',
      items: [{ id: 'settings', label: t('admin.showcase.sample.settings'), icon: 'settings' }],
    },
  ];
}

export function ActionBarShowcase() {
  const t = useT();
  const save = <Button>{t('admin.showcase.sample.save')}</Button>;
  return (
    <Board name="ActionBar">
      <State label={t('admin.showcase.state.primaryOnly')} wide>
        <ActionBar primary={save} />
      </State>
      <State label={t('admin.showcase.state.everyPart')} wide>
        <ActionBar
          secondary={<Button variant="secondary">{t('admin.showcase.sample.cancel')}</Button>}
          status={t('admin.showcase.sample.saved')}
          primary={save}
        />
      </State>
    </Board>
  );
}

function SamplePage() {
  const t = useT();
  return (
    <Page
      title={t('admin.showcase.sample.people')}
      crumbs={[t('admin.showcase.sample.work'), t('admin.showcase.sample.people')]}
      sub={t('admin.showcase.sample.pageSub')}
      audit
      actions={<IconButton icon="refresh-cw" label={t('admin.showcase.sample.refresh')} />}
      margin={
        <Panel title={t('admin.showcase.sample.details')}>
          {t('admin.showcase.sample.panelText')}
        </Panel>
      }
      actionBar={<ActionBar primary={<Button>{t('admin.showcase.sample.save')}</Button>} />}
    >
      <Panel title={t('admin.showcase.sample.panelTitle')}>
        {t('admin.showcase.sample.panelText')}
      </Panel>
    </Page>
  );
}

export function PageShowcase() {
  return <SamplePage />;
}

export function FrameOptionsShowcase() {
  const t = useT();
  return (
    <div className="ac-showcase-frame-options" style={{ height: '100%' }}>
      <style>{'.ac-showcase-frame-options main { background: var(--surface-page); }'}</style>
      <Page
        transparent
        title={t('admin.showcase.sample.people')}
        actionBar={
          <ActionBar fullWidth primary={<Button>{t('admin.showcase.sample.save')}</Button>} />
        }
      >
        <Panel title={t('admin.showcase.sample.panelTitle')}>
          {t('admin.showcase.sample.panelText')}
        </Panel>
      </Page>
    </div>
  );
}

export function AdminFrameShowcase() {
  const t = useT();
  return (
    <AdminFrame
      topBar={
        <TopBar
          product={t('admin.showcase.sample.product')}
          env="development"
          railCollapsed={false}
          onToggleRail={tap}
        />
      }
      rail={
        <Rail
          sections={useSections()}
          current="people"
          onGo={tap}
          label={t('admin.showcase.sample.navigation')}
        />
      }
    >
      <SamplePage />
    </AdminFrame>
  );
}

export function RailShowcase() {
  const t = useT();
  const sections = useSections();
  const label = t('admin.showcase.sample.navigation');
  return (
    <Board name="Rail">
      <State label={t('admin.showcase.state.open')}>
        <Rail sections={sections} current="people" onGo={tap} label={label} />
      </State>
      <State label={t('admin.showcase.state.collapsed')}>
        <Rail sections={sections} current="people" onGo={tap} label={label} collapsed />
      </State>
    </Board>
  );
}
