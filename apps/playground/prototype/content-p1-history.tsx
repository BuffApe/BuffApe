// Draft P1: a doc's history: its versions by who and when, one shown read only, and restore.
import { useLocale } from '@buffcore/i18n/react';
import { Badge } from '../../../packages/admin-shell/src/components/Badge.tsx';
import { Banner } from '../../../packages/admin-shell/src/components/Banner.tsx';
import { Button } from '../../../packages/admin-shell/src/components/Button.tsx';
import { Page } from '../../../packages/admin-shell/src/components/Page.tsx';
import { Panel } from '../../../packages/admin-shell/src/components/Panel.tsx';
import { bodyText, captionText } from '../../../packages/admin-shell/src/components/styles.ts';
import { BlockDrawing, Data, MARK, WithData } from './content-p1-blocks.tsx';
import type { DrawnBlock, VersionRow } from './content-p1-data.ts';
import { useP1T } from './content-p1-words.ts';

const tap = () => {};

export interface ContentP1HistoryProps {
  title: string;
  versions: readonly VersionRow[];
  /** The version shown, and its blocks. */
  selected: number;
  body: readonly DrawnBlock[];
}

export function ContentP1History({ title, versions, selected, body }: ContentP1HistoryProps) {
  const t = useP1T();
  const { locale } = useLocale();
  const when = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  });
  const draft = versions.find((v) => v.state === 'draft');
  return (
    <Page
      audit={false}
      crumbs={[t('p1.docs.title'), title, t('p1.history.title')]}
      title={t('p1.history.title')}
      sub={t('p1.history.sub')}
      actions={
        <Button variant="secondary" icon="arrow-left" onClick={tap}>
          {t('p1.history.back')}
        </Button>
      }
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 'var(--space-5)',
          alignItems: 'flex-start',
        }}
      >
        <div style={{ flex: '1 1 18rem', minWidth: 0 }}>
          <Panel title={t('p1.history.list')} flush>
            <ol
              aria-label={t('p1.history.list')}
              style={{ listStyle: 'none', margin: 0, padding: 0 }}
            >
              {versions.map((v, i) => {
                const on = v.no === selected;
                return (
                  <li
                    key={v.no}
                    aria-current={on ? 'true' : undefined}
                    style={{
                      display: 'grid',
                      gap: 'var(--space-1)',
                      padding: 'var(--space-3) var(--space-4)',
                      minBlockSize: 'var(--control-lg)',
                      borderBlockStart: i
                        ? 'var(--border-width-hairline) solid var(--border-hairline)'
                        : 0,
                      background: on ? 'var(--surface-selected)' : undefined,
                      cursor: 'pointer',
                    }}
                  >
                    <span
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: 'var(--space-2)',
                        alignItems: 'center',
                      }}
                    >
                      <span
                        style={{
                          ...bodyText,
                          color: 'var(--text-strong)',
                          fontWeight: 'var(--weight-semibold)',
                        }}
                      >
                        {t('p1.history.version', { no: v.no })}
                      </span>
                      {v.state === 'draft' && (
                        <Badge tone="neutral" icon="pencil">
                          {t('p1.history.draft')}
                        </Badge>
                      )}
                      {v.state === 'live' && (
                        <Badge tone="success" icon="circle-check">
                          {t('p1.history.live')}
                        </Badge>
                      )}
                    </span>
                    <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
                      <Data>{v.by}</Data> · {when.format(new Date(v.at))}
                    </span>
                  </li>
                );
              })}
            </ol>
          </Panel>
        </div>
        <div style={{ flex: '999 1 30rem', minWidth: 0 }}>
          <Panel
            title={t('p1.history.preview', { no: selected })}
            action={
              <Button icon="rotate-ccw" onClick={tap}>
                {t('p1.history.restore')}
              </Button>
            }
          >
            <div style={{ display: 'grid', gap: 'var(--space-4)' }}>
              {draft && draft.no !== selected ? (
                <Banner tone="attention" title={t('p1.history.replacesTitle')}>
                  <WithData
                    text={t('p1.history.replaces', {
                      who: MARK,
                      when: when.format(new Date(draft.at)),
                    })}
                    values={[draft.by]}
                  />
                </Banner>
              ) : (
                <p style={{ ...captionText, margin: 0, fontWeight: 'var(--weight-regular)' }}>
                  {t('p1.history.restoreNote')}
                </p>
              )}
              <div style={{ display: 'grid', gap: 'var(--space-3)', maxWidth: '44rem' }}>
                {body.map((b) => (
                  <BlockDrawing key={b.id} block={b} />
                ))}
              </div>
            </div>
          </Panel>
        </div>
      </div>
    </Page>
  );
}
