// The showcase of the console's data components: lists, key-value pairs, JSON, Markdown, panels,
// numbers and bars. Numbers and days through Intl, in the operator's language.
import { useLocale, useT } from '@buffcore/i18n/react';
import { Badge } from '../components/Badge.tsx';
import { Button } from '../components/Button.tsx';
import { DataList } from '../components/DataList.tsx';
import { DayBars } from '../components/DayBars.tsx';
import { JsonView } from '../components/JsonView.tsx';
import { KV } from '../components/KV.tsx';
import { Markdown } from '../components/Markdown.tsx';
import { Meter } from '../components/Meter.tsx';
import { Metrics } from '../components/Metrics.tsx';
import { Panel } from '../components/Panel.tsx';
import { SparkBars } from '../components/SparkBars.tsx';
import { captionText } from '../components/styles.ts';
import { useFormat } from '../hooks.ts';
import { Board, Data, State, tap } from './board.tsx';

const VALUES = [3, 5, 4, 8, 6, 9, 7, 12, 10, 11, 9, 14, 13, 15];
const START = Date.UTC(2026, 9, 1);

/** Fourteen made-up days of values, each day and value in words. */
function useDays() {
  const { locale } = useLocale();
  const { number } = useFormat();
  const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return VALUES.map((value, i) => {
    const date = day.format(START + i * 86_400_000);
    return {
      key: String(i),
      value,
      day: date,
      text: `${date}: ${number(value)}`,
      tick: i % 7 === 0,
    };
  });
}

export function DataListShowcase() {
  const t = useT();
  const { number } = useFormat();
  const cols = [
    { k: t('admin.showcase.sample.name') },
    { k: t('admin.showcase.sample.status') },
    { k: t('admin.showcase.sample.count'), end: true },
  ];
  const rows = [
    {
      id: 'a',
      cells: [
        { v: 'Ada', el: <Data>Ada</Data> },
        { el: <Badge status="healthy" /> },
        { v: number(12) },
      ],
    },
    {
      id: 'b',
      cells: [
        { v: 'Grace', el: <Data>Grace</Data> },
        { el: <Badge status="degraded" /> },
        { v: number(3) },
      ],
    },
    {
      id: 'c',
      cells: [
        { v: 'Linus', el: <Data>Linus</Data> },
        { el: <Badge status="unknown" /> },
        { v: number(0) },
      ],
    },
  ];
  const label = t('admin.showcase.sample.people');
  return (
    <Board name="DataList">
      <State label={t('admin.showcase.state.selected')} wide>
        <DataList cols={cols} rows={rows} selected="b" onRow={tap} label={label} />
      </State>
      <State label={t('admin.showcase.state.dense')} wide>
        <DataList cols={cols} rows={rows} dense label={label} />
      </State>
      <State label={t('admin.showcase.state.empty')} wide>
        <DataList
          cols={cols}
          rows={[]}
          empty={t('admin.showcase.sample.emptyTitle')}
          label={label}
        />
      </State>
    </Board>
  );
}

export function KVShowcase() {
  const t = useT();
  const items = [
    [t('admin.showcase.sample.name'), <Data key="n">Ada</Data>],
    [t('admin.showcase.sample.email'), <Data key="e">ada@example.test</Data>],
    [t('admin.showcase.sample.status'), <Badge key="s" status="healthy" />],
    [t('admin.showcase.sample.language'), t('admin.showcase.sample.english')],
  ] as const;
  return (
    <Board name="KV">
      <State label={t('admin.showcase.state.oneColumn')}>
        <KV items={items} />
      </State>
      <State label={t('admin.showcase.state.twoColumns')} wide>
        <KV items={items} cols={2} />
      </State>
    </Board>
  );
}

export function JsonViewShowcase() {
  const t = useT();
  const value = { id: 'note_01', title: 'Groceries', done: false, tags: ['home', 'weekly'] };
  return (
    <Board name="JsonView">
      <State label={t('admin.showcase.state.default')} wide>
        <JsonView value={value} label={t('admin.showcase.sample.content')} />
      </State>
    </Board>
  );
}

export function MarkdownShowcase() {
  const t = useT();
  return (
    <Board name="Markdown">
      <State label={t('admin.showcase.state.default')} wide>
        <Markdown source={t('admin.showcase.sample.markdown')} />
      </State>
    </Board>
  );
}

export function PanelShowcase() {
  const t = useT();
  return (
    <Board name="Panel">
      <State label={t('admin.showcase.state.titleAction')}>
        <Panel
          title={t('admin.showcase.sample.panelTitle')}
          action={<Button size="sm">{t('admin.showcase.sample.edit')}</Button>}
        >
          {t('admin.showcase.sample.panelText')}
        </Panel>
      </State>
      <State label={t('admin.showcase.state.plain')}>
        <Panel>{t('admin.showcase.sample.panelText')}</Panel>
      </State>
    </Board>
  );
}

export function MetricsShowcase() {
  const t = useT();
  const { number, percent } = useFormat();
  return (
    <Board name="Metrics">
      <State label={t('admin.showcase.state.default')} wide>
        <Metrics
          label={t('admin.showcase.sample.totals')}
          items={[
            { label: t('admin.showcase.sample.people'), value: number(1284) },
            {
              label: t('admin.showcase.sample.active'),
              value: percent(0.42),
              detail: t('admin.showcase.sample.lastWeek'),
            },
            { label: t('admin.showcase.sample.count'), value: number(37) },
          ]}
        />
      </State>
    </Board>
  );
}

export function MeterShowcase() {
  const t = useT();
  const { percent } = useFormat();
  const tones = [
    ['brand', 0.3],
    ['attention', 0.85],
    ['error', 1.2],
  ] as const;
  return (
    <Board name="Meter">
      {tones.map(([tone, share]) => (
        <State key={tone} label={t(`admin.showcase.tone.${tone}`)} wide>
          <Meter value={share} max={1} tone={tone} label={percent(share)} />
          <span style={captionText}>{percent(share)}</span>
        </State>
      ))}
    </Board>
  );
}

export function DayBarsShowcase() {
  const t = useT();
  const { number } = useFormat();
  return (
    <Board name="DayBars">
      <State label={t('admin.showcase.state.default')} wide>
        <DayBars
          label={t('admin.showcase.sample.byDay')}
          bars={useDays()}
          maxText={number(Math.max(...VALUES))}
        />
      </State>
    </Board>
  );
}

export function SparkBarsShowcase() {
  const t = useT();
  return (
    <Board name="SparkBars">
      <State label={t('admin.showcase.state.default')}>
        <SparkBars label={t('admin.showcase.sample.byDay')} bars={useDays()} />
      </State>
    </Board>
  );
}
