// A record's history, moved from draft P1: its versions by who and when, one shown read only, and
// restore, which names the draft it would replace. A view: `HistoryScreen` wires it.
import { Badge, Banner, Button, Page, Panel } from '@buffcore/admin-shell';
import type { SavedBlock } from '@buffcore/contracts/content';
import { useLocale, useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { BlockDrawing, bodyText, captionText, Data, MARK, WithData } from '../parts.tsx';
import type { VersionEntryRow } from './contract.ts';

export interface HistoryViewProps {
  title: string;
  versions: readonly VersionEntryRow[];
  /** The version shown, and its blocks (null while it loads). */
  selected: string | null;
  body: readonly SavedBlock[] | null;
  onSelect: (versionId: string) => void;
  onRestore: () => void;
  onBack: () => void;
  restoring?: boolean;
  /** A block's name by type. */
  label: (type: string) => string;
  /** Who saved a version, by ID, as the console names people. */
  who: (id: string) => string;
  /** When the current draft is scheduled to go live, which a restore cancels. */
  publishAt?: string | null;
  /** Someone saved the draft since History opened: a restore waits for Reload. */
  stale?: boolean;
  onReload?: () => void;
  state?: ReactNode;
}

export function HistoryView(props: HistoryViewProps) {
  const { versions, selected } = props;
  const t = useT();
  const { locale } = useLocale();
  const when = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const draft = versions.find((v) => v.state === 'draft');
  const shown = versions.find((v) => v.versionId === selected);
  return (
    <Page
      audit={false}
      crumbs={[t('publish.admin.list.title'), props.title, t('publish.admin.history.title')]}
      title={t('publish.admin.history.title')}
      sub={t('publish.admin.history.sub')}
      actions={
        <Button variant="secondary" icon="arrow-left" onClick={props.onBack}>
          {t('publish.admin.history.back')}
        </Button>
      }
    >
      {props.state}
      {props.stale && (
        <Banner
          tone="attention"
          action={
            <Button variant="secondary" size="sm" onClick={props.onReload}>
              {t('publish.admin.edit.reload')}
            </Button>
          }
        >
          {t('publish.admin.history.stale')}
        </Banner>
      )}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 'var(--space-5)',
          alignItems: 'flex-start',
        }}
      >
        <div style={{ flex: '1 1 18rem', minWidth: 0 }}>
          <Panel title={t('publish.admin.history.list')} flush>
            <ol
              aria-label={t('publish.admin.history.list')}
              style={{ listStyle: 'none', margin: 0, padding: 0 }}
            >
              {versions.map((v, i) => {
                const on = v.versionId === selected;
                return (
                  <li
                    key={v.versionId}
                    style={{
                      borderBlockStart: i
                        ? 'var(--border-width-hairline) solid var(--border-hairline)'
                        : 0,
                    }}
                  >
                    <button
                      type="button"
                      aria-current={on ? 'true' : undefined}
                      onClick={() => props.onSelect(v.versionId)}
                      style={{
                        all: 'unset',
                        boxSizing: 'border-box',
                        inlineSize: '100%',
                        display: 'grid',
                        gap: 'var(--space-1)',
                        padding: 'var(--space-3) var(--space-4)',
                        minBlockSize: 'var(--control-lg)',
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
                          {t('publish.admin.history.version', { no: v.versionNo })}
                        </span>
                        {v.state === 'draft' && (
                          <Badge tone="neutral" icon="pencil">
                            {t('publish.admin.history.draft')}
                          </Badge>
                        )}
                        {v.state === 'live' && (
                          <Badge tone="success" icon="circle-check">
                            {t('publish.admin.history.live')}
                          </Badge>
                        )}
                      </span>
                      <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
                        <Data>{props.who(v.savedBy)}</Data> · {when.format(new Date(v.savedAt))}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </Panel>
        </div>
        <div style={{ flex: '999 1 30rem', minWidth: 0 }}>
          {shown && (
            <Panel
              title={t('publish.admin.history.preview', { no: shown.versionNo })}
              action={
                shown.state !== 'draft' && (
                  <Button
                    icon="rotate-ccw"
                    loading={props.restoring}
                    disabled={props.stale}
                    onClick={props.onRestore}
                  >
                    {t('publish.admin.history.restore')}
                  </Button>
                )
              }
            >
              <div style={{ display: 'grid', gap: 'var(--space-4)' }}>
                {draft && draft.versionId !== selected ? (
                  <Banner tone="attention" title={t('publish.admin.history.replacesTitle')}>
                    <WithData
                      text={
                        props.publishAt
                          ? t('publish.admin.history.replacesScheduled', {
                              who: MARK,
                              when: when.format(new Date(draft.savedAt)),
                              at: when.format(new Date(props.publishAt)),
                            })
                          : t('publish.admin.history.replaces', {
                              who: MARK,
                              when: when.format(new Date(draft.savedAt)),
                            })
                      }
                      values={[props.who(draft.savedBy)]}
                    />
                  </Banner>
                ) : (
                  <p style={{ ...captionText, margin: 0, fontWeight: 'var(--weight-regular)' }}>
                    {t('publish.admin.history.restoreNote')}
                  </p>
                )}
                <div style={{ display: 'grid', gap: 'var(--space-3)', maxWidth: '44rem' }}>
                  {(props.body ?? []).map((b, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: a fixed, read-only body
                    <BlockDrawing key={i} block={b} label={props.label(b.type)} />
                  ))}
                </div>
              </div>
            </Panel>
          )}
        </div>
      </div>
    </Page>
  );
}
