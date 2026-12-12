// Draft P1: the block editor for one doc, in each moment the scenes show. A view: props in, UI out.
import { useLocale } from '@buffcore/i18n/react';
import { Banner } from '../../../packages/admin-shell/src/components/Banner.tsx';
import { Button } from '../../../packages/admin-shell/src/components/Button.tsx';
import { Icon } from '../../../packages/admin-shell/src/components/Icon.tsx';
import { Page } from '../../../packages/admin-shell/src/components/Page.tsx';
import { Panel } from '../../../packages/admin-shell/src/components/Panel.tsx';
import { Select } from '../../../packages/admin-shell/src/components/Select.tsx';
import { captionText } from '../../../packages/admin-shell/src/components/styles.ts';
import { TextField } from '../../../packages/admin-shell/src/components/TextField.tsx';
import { AskEditorSheet } from './content-p1-ask.tsx';
import { Canvas, StatusBadge } from './content-p1-blocks.tsx';
import type { DrawnBlock, MediaRow } from './content-p1-data.ts';
import { BlockPicker, MediaPicker, ScheduleSheet } from './content-p1-sheets.tsx';
import { useP1T } from './content-p1-words.ts';

export type EditorMoment =
  | 'empty'
  | 'editing'
  | 'picker'
  | 'refused-block'
  | 'refused-setting'
  | 'schedule'
  | 'media-picker'
  | 'writer'
  | 'ask-editor';

export interface ContentP1EditorProps {
  moment: EditorMoment;
  title: string;
  path: string;
  blocks: readonly DrawnBlock[];
  /** When the draft was last saved, and the time the scene is drawn at (ISO). */
  saved: string;
  now: string;
  media: readonly MediaRow[];
  /** The person's time zone, for scheduling. */
  zone: string;
  /** Drawn at a phone's width: settings open under their block, the picker as a bottom sheet. */
  phone?: boolean;
}

const tap = () => {};

/** Which block each moment has selected or refused. */
const SELECTED: Partial<Record<EditorMoment, string>> = {
  editing: 'b3',
  'refused-setting': 'b3',
  writer: 'b3',
  'ask-editor': 'b3',
  'media-picker': 'b5',
};

export function ContentP1Editor(props: ContentP1EditorProps) {
  const { moment, blocks } = props;
  const t = useP1T();
  const { locale } = useLocale();
  const empty = moment === 'empty';
  const writer = moment === 'writer' || moment === 'ask-editor';
  const selected = SELECTED[moment];
  const settings = moment === 'editing' || moment === 'refused-setting' || writer;
  const ago = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(
    -Math.round((Date.parse(props.now) - Date.parse(props.saved)) / 60_000),
    'minute',
  );
  return (
    <Page
      audit={false}
      crumbs={[t('p1.docs.title'), empty ? t('p1.edit.crumbNew') : props.title]}
      title={empty ? t('p1.edit.crumbNew') : <span translate="no">{props.title}</span>}
      sub={
        <span
          style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'center' }}
        >
          <StatusBadge status={empty ? 'draft' : 'published'} />
          <span style={captionText}>
            {empty
              ? t('p1.edit.newState')
              : `${t('p1.edit.liveNote')} ${t('p1.edit.saved', { when: ago })}`}
          </span>
        </span>
      }
      actions={
        <span style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
          <Button variant="secondary" icon="eye" disabled={empty} onClick={tap}>
            {t('p1.edit.preview')}
          </Button>
          {writer ? (
            <Button icon="send" onClick={tap}>
              {t('p1.edit.askEditor')}
            </Button>
          ) : (
            <>
              <Button variant="secondary" icon="clock" disabled={empty} onClick={tap}>
                {t('p1.edit.schedule')}
              </Button>
              <Button disabled={empty} onClick={tap}>
                {t('p1.edit.publish')}
              </Button>
            </>
          )}
        </span>
      }
    >
      {writer && <Banner tone="info">{t('p1.edit.writerNote')}</Banner>}
      {moment === 'refused-block' && (
        <Banner
          tone="error"
          title={t('p1.refused.title')}
          action={
            <Button variant="secondary" size="sm" onClick={tap}>
              {t('p1.refused.remove')}
            </Button>
          }
        >
          {t('p1.refused.missing', { block: 'Pricing table' })}
        </Banner>
      )}
      {moment === 'refused-setting' && (
        <Banner tone="error" title={t('p1.refused.title')}>
          {t('p1.refused.setting')}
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
          aria-label={t('p1.edit.body')}
          style={{ flex: '999 1 30rem', minWidth: 0, display: 'grid', gap: 'var(--space-4)' }}
        >
          <div style={{ display: 'grid', gap: 'var(--space-3)', maxWidth: '44rem' }}>
            <TextField
              label={t('p1.edit.titleLabel')}
              value={empty ? '' : props.title}
              placeholder={t('p1.edit.titlePlaceholder')}
            />
            <TextField label={t('p1.edit.pathLabel')} value={empty ? '/docs/' : props.path} mono />
          </div>
          <div style={{ maxWidth: '44rem' }}>
            <Canvas
              blocks={empty ? [] : blocks}
              selected={selected}
              refused={moment === 'refused-block' ? 'b6' : undefined}
              after={<After moment={moment} phone={props.phone} />}
              inline={
                settings && props.phone ? (
                  <CalloutSettings invalid={moment === 'refused-setting'} />
                ) : undefined
              }
            />
          </div>
        </section>
        {settings && !props.phone && <CalloutSettings invalid={moment === 'refused-setting'} />}
      </div>
      {moment === 'schedule' && <ScheduleSheet zone={props.zone} />}
      {moment === 'media-picker' && <MediaPicker media={props.media} />}
      {moment === 'ask-editor' && <AskEditorSheet />}
    </Page>
  );
}

/** Under the last block: the empty line's hint, the picker, or a quiet "add a block". */
function After({ moment, phone }: { moment: EditorMoment; phone?: boolean }) {
  const t = useP1T();
  if (moment === 'picker') return <BlockPicker sheet={phone} />;
  if (moment !== 'empty' && moment !== 'editing') return null;
  return (
    <div
      style={{
        display: 'flex',
        gap: 'var(--space-2)',
        alignItems: 'center',
        padding: 'var(--space-2)',
        color: 'var(--text-muted)',
        fontSize: 'var(--font-size-body)',
      }}
    >
      <Icon name="plus" size="var(--icon-sm)" />
      <span>{moment === 'empty' ? t('p1.edit.hint') : t('p1.edit.addBlock')}</span>
    </div>
  );
}

function CalloutSettings({ invalid }: { invalid: boolean }) {
  const t = useP1T();
  return (
    <div style={{ flex: '1 1 18rem', minWidth: 0 }}>
      <Panel title={t('p1.settings.title')}>
        <div style={{ display: 'grid', gap: 'var(--space-4)' }}>
          <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
            <Select
              label={t('p1.settings.tone')}
              value={invalid ? 'danger' : 'tip'}
              onChange={tap}
              options={[
                { value: 'info', label: t('p1.settings.toneInfo') },
                { value: 'tip', label: t('p1.settings.toneTip') },
                { value: 'warning', label: t('p1.settings.toneWarning') },
                ...(invalid ? [{ value: 'danger', label: t('p1.settings.toneDanger') }] : []),
              ]}
            />
            {invalid && (
              <span
                role="alert"
                style={{
                  ...captionText,
                  color: 'var(--error-ink)',
                  display: 'flex',
                  gap: 'var(--space-1)',
                }}
              >
                <Icon name="circle-alert" size="var(--icon-sm)" />
                {t('p1.settings.toneError')}
              </span>
            )}
          </div>
          <TextField
            label={t('p1.settings.heading')}
            value="Already installed?"
            help={t('p1.settings.headingHelp')}
          />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
            <Button variant="secondary" size="sm" icon="chevron-up" onClick={tap}>
              {t('p1.settings.up')}
            </Button>
            <Button variant="secondary" size="sm" icon="chevron-down" onClick={tap}>
              {t('p1.settings.down')}
            </Button>
            <Button variant="ghost" size="sm" icon="x" onClick={tap}>
              {t('p1.settings.remove')}
            </Button>
          </div>
        </div>
      </Panel>
    </div>
  );
}
