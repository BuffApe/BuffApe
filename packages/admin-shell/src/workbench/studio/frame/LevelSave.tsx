// The level's one save line ("Saved", "Saving…", "Couldn't save. You're still on Review." with Try
// again) and its Details fold: the server's words, the levels in effect and saved, and what a save
// includes. Files outside this save are counted, never listed.
import { limitedLevel } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import type { RefObject } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Disclosure } from '../../../components/Disclosure.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { bodyText, captionText } from '../../../components/styles.ts';
import { toneVars } from '../../../components/tone.ts';
import type { LevelChoice } from '../../app/level-choice.tsx';
import type { Level } from '../types.ts';

type Status = LevelChoice['status'];

const look: Record<
  Status,
  {
    icon: 'circle-check' | 'circle-alert' | 'circle-help' | 'loader-circle' | 'triangle-alert';
    color: string;
    /** The icon's own color, when it differs from the words'. */
    ink?: string;
  }
> = {
  saved: { icon: 'circle-check', color: 'var(--text-muted)' },
  pending: { icon: 'loader-circle', color: 'var(--text-muted)' },
  unsaved: { icon: 'circle-help', color: 'var(--text-muted)' },
  unknown: { icon: 'circle-help', color: 'var(--text-muted)' },
  // The attention ink is for the icon only: on the page it is too light for small words.
  partial: { icon: 'triangle-alert', color: 'var(--text-body)', ink: toneVars('attention').ink },
  refused: { icon: 'circle-alert', color: 'var(--error-ink)' },
};

const quiet = { margin: 0 } as const;

interface Props {
  store: LevelChoice;
  onLevel?: (level: Level) => void;
  choices: RefObject<HTMLFieldSetElement | null>;
}

export function LevelSave({ store, onLevel, choices }: Props) {
  const t = useT();
  const { status, proposed, effective } = store;
  const alert = status === 'refused' || status === 'partial';
  return (
    <div style={{ display: 'grid', gap: 'var(--space-1)' }}>
      <div
        style={{
          ...bodyText,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 'var(--space-2) var(--space-3)',
          minBlockSize: 'var(--target)',
        }}
      >
        <div
          id="studio-level-save"
          role={alert ? 'alert' : 'status'}
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 'var(--space-2)',
            flex: '1 1 calc(var(--space-6) * 8)',
            minInlineSize: 0,
            color: look[status].color,
          }}
        >
          <span
            style={{
              display: 'inline-flex',
              paddingBlockStart: 'var(--space-1)',
              color: look[status].ink,
            }}
          >
            <Icon name={look[status].icon} size="var(--icon-sm)" />
          </span>
          <span>
            <span>{t(`studio.level.status.${status}`)}</span>
            {status === 'refused' && effective && (
              <>
                {' '}
                <span>
                  {t('studio.level.still', { level: t(`studio.level.level.${effective}`) })}
                </span>
              </>
            )}
            {(status === 'pending' || status === 'unsaved') && (
              <>
                {' '}
                <Timing store={store} />
              </>
            )}
          </span>
        </div>
        {status === 'refused' && proposed && (
          <Button
            size="md"
            variant="secondary"
            icon="refresh-cw"
            disabled={!onLevel}
            style={{ minBlockSize: 'var(--target)' }}
            onClick={() => {
              onLevel?.(proposed);
              // This button leaves while its save runs: focus moves to the chosen level, which
              // stays, so it stays in the sheet and Escape still closes it.
              choices.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
            }}
          >
            {t('studio.level.retry')}
          </Button>
        )}
      </div>
      <Disclosure summary={t('studio.level.details')}>
        <Details store={store} />
      </Disclosure>
    </div>
  );
}

/**
 * When the selection differs from the saved level: the server lands a choice at or below the saved
 * level at once (it only lowers authority); one above waits for a commit. The saved level is in
 * effect only while nothing lowers it.
 */
function Timing({ store, block = false }: { store: LevelChoice; block?: boolean }) {
  const t = useT();
  const { proposed, committed, effective } = store;
  if (!effective || !committed || !proposed || proposed === committed) return null;
  const Tag = block ? 'p' : 'span';
  if (limitedLevel(committed, proposed) === proposed)
    return (
      <Tag data-timing style={quiet}>
        {t('studio.level.downgrade')}
      </Tag>
    );
  return (
    <Tag data-timing style={quiet}>
      <span>{t('studio.level.upgrade')}</span>
      {effective === committed && <span> {t('studio.level.upgradeStays')}</span>}
    </Tag>
  );
}

function Details({ store }: { store: LevelChoice }) {
  const t = useT();
  const { status, detail, other, unconfirmed } = store;
  return (
    <div
      style={{
        ...captionText,
        fontWeight: 'var(--weight-regular)',
        display: 'grid',
        gap: 'var(--space-2)',
      }}
    >
      {status === 'partial' && <p style={quiet}>{t('studio.level.partialNote')}</p>}
      {/* No answer came back, so the save may have landed: the next read tells. */}
      {status === 'refused' && unconfirmed && (
        <p data-unconfirmed style={quiet}>
          {t('studio.level.unconfirmed')}
        </p>
      )}
      {status === 'refused' && detail && <p style={quiet}>{t('studio.level.why')}</p>}
      {detail && (
        <p data-reason style={{ ...quiet, whiteSpace: 'pre-line' }}>
          {detail}
        </p>
      )}
      {!!other && <p style={quiet}>{t('studio.level.other', { count: other })}</p>}
      {status === 'refused' && <Timing store={store} block />}
      <dl
        style={{
          ...quiet,
          display: 'grid',
          gridTemplateColumns: 'auto 1fr',
          gap: 'var(--space-1) var(--space-3)',
        }}
      >
        {(['effective', 'committed'] as const).map((kind) => {
          const level = store[kind];
          return (
            <div key={kind} data-level={kind} style={{ display: 'contents' }}>
              <dt>{t(`studio.level.${kind}`)}</dt>
              <dd style={quiet}>
                <strong>
                  {level ? t(`studio.level.level.${level}`) : t('studio.level.unknown')}
                </strong>
              </dd>
            </div>
          );
        })}
      </dl>
      {store.commit && (
        <p style={quiet}>
          {t('studio.level.commit')} <code>{store.commit}</code>
        </p>
      )}
      <p style={quiet}>{t('studio.level.where')}</p>
      <p style={quiet}>{t('studio.level.scope')}</p>
    </div>
  );
}
