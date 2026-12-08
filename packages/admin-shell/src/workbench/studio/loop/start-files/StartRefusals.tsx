// What the start page says when files cannot all come in: over the budget (with the real totals),
// a line that looks like a key (file and line, its value never shown; leaving the file out is the
// default), and any other refusal in the server's own words. The same limits as the chat's.
import { SOURCES_MAX_BYTES } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../../../components/Banner.tsx';
import { Choice } from '../../../../components/Choice.tsx';
import { monoText } from '../../../../components/styles.ts';
import { useSize } from './StartFiles.tsx';
import type { StartFilesView, StartSecret } from './types.ts';

function SecretCard({ secret, view }: { secret: StartSecret; view: StartFilesView }) {
  const t = useT();
  return (
    <Banner
      tone="attention"
      icon="key-round"
      title={
        <span translate="no">
          {t('studio.files.secret.title', { name: secret.path, line: secret.line })}
        </span>
      }
    >
      <span style={{ display: 'grid', gap: 'var(--space-3)' }}>
        <span translate="no" style={monoText}>
          {t('studio.files.secret.line', { line: secret.line, rule: secret.rule })}
        </span>
        <span>{t('studio.files.secret.body')}</span>
        {secret.cut ? (
          <Choice
            label={t('studio.files.secret.choice')}
            value={secret.choice}
            disabled={view.busy || !view.onSecret}
            onChange={(choice) => view.onSecret?.(secret.path, choice)}
            options={[
              {
                value: 'leave',
                label: t('studio.files.secret.leave'),
                help: t('studio.files.secret.leaveHelp'),
              },
              {
                value: 'keep',
                label: t('studio.files.secret.keep'),
                help: t('studio.files.secret.keepHelp'),
              },
            ]}
          />
        ) : (
          <span>{t('studio.files.secret.only')}</span>
        )}
      </span>
    </Banner>
  );
}

export function StartRefusals({ view }: { view: StartFilesView }) {
  const t = useT();
  const size = useSize();
  const { refusal } = view;
  return (
    <>
      {refusal && (
        <Banner
          tone="error"
          title={
            <span translate="no">{t('studio.files.refused.title', { name: refusal.name })}</span>
          }
          onDismiss={view.onDismiss}
          dismissLabel={t('studio.files.refused.dismiss')}
        >
          {refusal.kind === 'over'
            ? t('studio.files.refused.over', {
                files: t('studio.files.count', { count: refusal.count }),
                size: size(refusal.bytes),
                total: size(refusal.total),
                max: size(SOURCES_MAX_BYTES),
              })
            : refusal.text}
        </Banner>
      )}
      {view.secrets?.map((secret) => (
        <SecretCard key={secret.path} secret={secret} view={view} />
      ))}
    </>
  );
}
