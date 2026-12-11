import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { bodyText, monoText } from '../../../components/styles.ts';
import { FileNames, ReviewedSaveFiles } from './ReviewedSaveFiles.tsx';
import { savePathLabel } from './save-path-label.ts';
import type { ReviewedSave } from './useReviewedSave.ts';

const stack = { display: 'grid', gap: 'var(--space-3)', minInlineSize: 0 } as const;
const button = {
  whiteSpace: 'normal',
  height: 'auto',
  minBlockSize: 'var(--control-lg)',
  minInlineSize: 'var(--control-lg)',
  maxInlineSize: '100%',
  paddingBlock: 'var(--space-2)',
} as const;
const code = { ...monoText, overflowWrap: 'anywhere' } as const;

/** The same one-click save for every studio step: the files shown, ticked, and one Save. */
export function ReviewedSaveView({ save }: { save: ReviewedSave }) {
  const t = useT();
  const completed = ['saved', 'recovery'].includes(save.phase);
  return (
    <section
      style={{ ...bodyText, ...stack, overflowWrap: 'anywhere' }}
      aria-label={t('studio.save.title')}
    >
      <p role="status" style={{ margin: 0, fontWeight: 'var(--weight-heading)' }}>
        {t(`studio.save.state.${save.phase}`)}
      </p>
      {save.phase === 'loading' ? null : save.phase === 'unknown' ? (
        <>
          <p style={{ margin: 0 }}>{t('studio.save.unknownNote')}</p>
          <Button size="lg" style={button} onClick={save.reload}>
            {t('studio.save.reload')}
          </Button>
        </>
      ) : (
        <>
          <div
            style={{
              ...stack,
              alignItems: 'start',
              gridTemplateColumns:
                'repeat(auto-fit, minmax(min(100%, calc(var(--space-6) * 18)), 1fr))',
            }}
          >
            <Panel title={t(completed ? 'studio.save.savedFiles' : 'studio.save.title')}>
              {!completed && <span>{t('studio.save.count', { count: save.files.length })}</span>}
              {!completed && (
                <p style={{ margin: 0 }}>
                  {t(
                    save.step === 'prototype'
                      ? 'studio.save.prototypeSelectionRule'
                      : 'studio.save.selectionRule',
                  )}
                </p>
              )}
              <ReviewedSaveFiles save={save} />
              {save.fingerprint && (
                <>
                  <span>{t('studio.save.identity')}</span>
                  <code translate="no" style={code}>
                    {save.fingerprint}
                  </code>
                </>
              )}
              {save.commit && (
                <code translate="no" style={code}>
                  {save.commit}
                </code>
              )}
            </Panel>
            {!completed && (
              <Panel title={t('studio.save.excluded')}>
                <p style={{ margin: 0 }}>{t('studio.save.excludeNote')}</p>
              </Panel>
            )}
          </div>
          {save.phase === 'recovery' && (
            <>
              <p style={{ margin: 0 }}>{t('studio.save.recoveryNote')}</p>
              <Button size="lg" style={button} onClick={save.reload}>
                {t('studio.save.reload')}
              </Button>
            </>
          )}
          {save.phase === 'refused' && (
            <Panel title={t('studio.save.hook')}>
              {save.refusal?.file && (
                <code translate="no" style={code}>
                  {savePathLabel(save.refusal.file)}
                </code>
              )}
              <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{save.refusal?.reason}</p>
              <p style={{ margin: 0 }}>{t('studio.save.retryNote')}</p>
              <Button size="lg" style={button} onClick={save.confirm}>
                {t('studio.save.retry')}
              </Button>
            </Panel>
          )}
          {['preview', 'changed'].includes(save.phase) && (
            <>
              {!save.files.length && <p style={{ margin: 0 }}>{t('studio.save.empty')}</p>}
              {/* An empty list can be stale (someone else saved): read it again. */}
              {!save.files.length && (
                <Button size="lg" style={button} onClick={save.reload}>
                  {t('studio.save.reload')}
                </Button>
              )}
              {save.checking && (
                <p role="status" style={{ margin: 0 }}>
                  {t('studio.save.checking')}
                </p>
              )}
              <Button
                size="lg"
                style={button}
                disabled={!save.files.length || !!save.checking}
                onClick={save.confirm}
              >
                {t('studio.save.confirm')}
              </Button>
            </>
          )}
        </>
      )}
      {save.detail && (
        <p role="status" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
          {save.detail}
        </p>
      )}
      {/* The server answers the files outside the save apart from its reason: named here. */}
      {save.detail && !!save.leftOut?.length && (
        <FileNames
          files={save.leftOut}
          summary={t('studio.loop.proto.save.other', { count: save.leftOut.length })}
        />
      )}
    </section>
  );
}
