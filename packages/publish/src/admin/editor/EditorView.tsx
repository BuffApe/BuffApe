// The block editor's page, moved from draft P1: title and path, the body, the selected block's
// settings (beside it, or under its block on a phone), the refusals and the actions a person's
// role allows. A view: the body and settings come in as parts (`EditorScreen` wires them).
import { Banner, Button, Page, TextField } from '@buffcore/admin-shell';
import type { RecordStatus } from '@buffcore/contracts/content';
import { useLocale, useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { captionText, StatusBadge } from '../parts.tsx';

/** Why the last publish was refused, as P1 shows it. */
export type Refusal =
  | { kind: 'missing'; block: string; onRemove: () => void }
  | { kind: 'setting'; block: string; field: string }
  | { kind: 'other' };

export interface EditorViewProps {
  /** Not created yet: nothing to preview, schedule or publish. */
  isNew: boolean;
  title: string;
  path: string;
  onTitle: (title: string) => void;
  onPath: (path: string) => void;
  status: RecordStatus;
  /** The live version's number, when one is live and a draft changes it. */
  liveNo: number | null;
  /** When the draft was last saved (ISO), and now; or saving now. */
  saved: string | null;
  now: string;
  saving?: boolean;
  /** The last save failed: shown as not saved, with Retry. */
  notSaved?: boolean;
  onRetry?: () => void;
  /** Why an action did nothing (no saved draft to name), as a banner. */
  problem?: string | undefined;
  /** A writer asks an editor; an editor publishes and schedules. */
  canPublish: boolean;
  refusal?: Refusal | undefined;
  /** The draft was saved by someone else since it was opened. */
  stale?: boolean;
  onReload: () => void;
  /** A field's problem, under it (a path taken, a title missing). */
  pathError?: string | undefined;
  notice?: string | undefined;
  onPreview: () => void;
  onSchedule: () => void;
  onPublish: () => void;
  onAsk: () => void;
  onHistory: () => void;
  busy?: boolean;
  /** The body (the editor and its picker), the settings panel, and any sheet open over them. */
  body: ReactNode;
  settings?: ReactNode;
  phone?: boolean;
  sheet?: ReactNode;
}

export function EditorView(props: EditorViewProps) {
  const t = useT();
  const { locale } = useLocale();
  const { isNew, canPublish } = props;
  const ago =
    props.saved &&
    new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(
      -Math.round((Date.parse(props.now) - Date.parse(props.saved)) / 60_000),
      'minute',
    );
  const state = props.saving
    ? t('publish.admin.edit.saving')
    : isNew || !ago
      ? t('publish.admin.edit.newState')
      : [
          props.liveNo ? t('publish.admin.edit.liveNote', { no: props.liveNo }) : '',
          t('publish.admin.edit.saved', { when: ago }),
        ]
          .filter(Boolean)
          .join(' ');
  const r = props.refusal;
  return (
    <Page
      audit={false}
      crumbs={[
        t('publish.admin.list.title'),
        isNew ? t('publish.admin.edit.crumbNew') : props.title,
      ]}
      title={isNew ? t('publish.admin.edit.crumbNew') : <span translate="no">{props.title}</span>}
      sub={
        <span
          style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'center' }}
        >
          <StatusBadge status={isNew ? 'draft' : props.status} />
          <span style={captionText} aria-live="polite">
            {props.notSaved ? t('publish.admin.edit.notSaved') : state}
          </span>
          {props.notSaved && props.onRetry && (
            <Button variant="secondary" size="sm" icon="refresh-cw" onClick={props.onRetry}>
              {t('publish.admin.edit.retry')}
            </Button>
          )}
        </span>
      }
      actions={
        <span style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
          <Button variant="ghost" icon="rotate-ccw" disabled={isNew} onClick={props.onHistory}>
            {t('publish.admin.edit.history')}
          </Button>
          <Button variant="secondary" icon="eye" disabled={isNew} onClick={props.onPreview}>
            {t('publish.admin.edit.preview')}
          </Button>
          {canPublish ? (
            <>
              <Button
                variant="secondary"
                icon="clock"
                disabled={isNew || props.busy}
                onClick={props.onSchedule}
              >
                {t('publish.admin.edit.schedule')}
              </Button>
              <Button disabled={isNew} loading={props.busy} onClick={props.onPublish}>
                {t('publish.admin.edit.publish')}
              </Button>
            </>
          ) : (
            <Button icon="send" disabled={isNew} onClick={props.onAsk}>
              {t('publish.admin.edit.askEditor')}
            </Button>
          )}
        </span>
      }
    >
      {!canPublish && <Banner tone="info">{t('publish.admin.edit.writerNote')}</Banner>}
      {props.stale && (
        <Banner
          tone="attention"
          action={
            <Button variant="secondary" size="sm" onClick={props.onReload}>
              {t('publish.admin.edit.reload')}
            </Button>
          }
        >
          {t('publish.admin.edit.stale')}
        </Banner>
      )}
      {props.notice && <Banner tone="success">{props.notice}</Banner>}
      {props.problem && <Banner tone="error">{props.problem}</Banner>}
      {r && (
        <Banner
          tone="error"
          title={t('publish.admin.refused.title')}
          action={
            r.kind === 'missing' && (
              <Button variant="secondary" size="sm" onClick={r.onRemove}>
                {t('publish.admin.refused.remove')}
              </Button>
            )
          }
        >
          {r.kind === 'missing'
            ? t('publish.admin.refused.missing', { block: r.block })
            : r.kind === 'setting'
              ? t('publish.admin.refused.setting', { block: r.block, field: r.field })
              : t('publish.admin.refused.other')}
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
        <section
          aria-label={t('publish.admin.edit.body')}
          style={{ flex: '999 1 30rem', minWidth: 0, display: 'grid', gap: 'var(--space-4)' }}
        >
          <div style={{ display: 'grid', gap: 'var(--space-3)', maxWidth: '44rem' }}>
            <TextField
              label={t('publish.admin.edit.titleLabel')}
              value={props.title}
              onChange={props.onTitle}
              placeholder={t('publish.admin.edit.titlePlaceholder')}
            />
            <TextField
              label={t('publish.admin.edit.pathLabel')}
              value={props.path}
              onChange={props.onPath}
              error={props.pathError}
              mono
            />
          </div>
          <div style={{ maxWidth: '44rem' }}>{props.body}</div>
        </section>
        {props.settings && !props.phone && (
          <div style={{ flex: '1 1 18rem', minWidth: 0 }}>{props.settings}</div>
        )}
      </div>
      {props.sheet}
    </Page>
  );
}
