// The top bar's level menu: one question, the four levels with a plain line each, a line when the
// level in effect could not be read or a save is out or answered, and a foot that says what always
// waits for a person (and, with Never ask on, that the agent doesn't stop for permission). Under the
// pill on a wide page; a sheet from the bottom on a phone. More options opens the full sheet.
import { useT } from '@buffcore/i18n/react';
import type { CSSProperties, ReactNode } from 'react';
import { useDialog } from '../../../components/dialog.ts';
import { Icon } from '../../../components/Icon.tsx';
import type { IconName } from '../../../components/icons.ts';
import type { LevelChoice } from '../../app/level-choice.tsx';
import type { Level } from '../types.ts';
import { ModeRow } from './ModeRow.tsx';
import { MODE_ORDER } from './mode-look.ts';

const card: CSSProperties = {
  zIndex: 50,
  display: 'grid',
  gap: 'var(--space-2)',
  boxSizing: 'border-box',
  padding: 'var(--space-3)',
  background: 'var(--surface-overlay)',
  color: 'var(--text-body)',
  border: 'var(--border-width-hairline) solid var(--border-default)',
  boxShadow: 'var(--shadow-overlay)',
  outline: 'none',
  animation: 'ac-rise var(--duration-base) var(--ease-emphasis)',
};
const under: CSSProperties = {
  ...card,
  position: 'absolute',
  insetBlockStart: 'calc(100% + var(--space-2))',
  insetInlineStart: 0,
  inlineSize: 'min(calc(var(--space-12) * 8), calc(100vw - var(--space-8)))',
  borderRadius: 'var(--radius-overlay)',
};
const bottom: CSSProperties = {
  ...card,
  position: 'fixed',
  insetInline: 0,
  insetBlockEnd: 0,
  maxBlockSize: '85dvh',
  overflowY: 'auto',
  padding: 'var(--space-4) var(--space-4) var(--space-6)',
  borderEndStartRadius: 0,
  borderEndEndRadius: 0,
  borderStartStartRadius: 'var(--radius-overlay)',
  borderStartEndRadius: 'var(--radius-overlay)',
};
const small = { margin: 0, fontSize: 'var(--font-size-caption)', lineHeight: 1.4 } as const;
/** The line that says why the levels can't be changed here: the sheet's id, as only one is open. */
const WHY = 'studio-level-right';

/** A link-looking button for the menu's two small actions. */
function Action({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        border: 0,
        padding: 0,
        background: 'none',
        color: 'inherit',
        font: 'inherit',
        textDecoration: 'underline',
        cursor: 'pointer',
        // A finger's size on any screen, though it reads as a link.
        minBlockSize: 'var(--target)',
      }}
    >
      {children}
    </button>
  );
}

/** One line with a small picture first: the always-a-person line and the Never ask line. */
function Said({ icon, children }: { icon: IconName; children: ReactNode }) {
  return (
    <span style={{ display: 'inline-flex', gap: 'var(--space-1)', alignItems: 'flex-start' }}>
      <span style={{ display: 'inline-flex', paddingBlockStart: 2 }}>
        <Icon name={icon} size="var(--icon-sm)" />
      </span>
      <span>{children}</span>
    </span>
  );
}

/** A save in flight or its answer, in the sheet's own words; its details stay in More options. */
function SaveLine({ store }: { store: LevelChoice }) {
  const t = useT();
  const { status, effective } = store;
  if (status !== 'pending' && status !== 'refused' && status !== 'partial' && status !== 'unsaved')
    return null;
  const alert = status === 'refused' || status === 'partial';
  return (
    <p
      role={alert ? 'alert' : 'status'}
      style={{
        ...small,
        paddingInline: 'var(--space-2)',
        color: status === 'refused' ? 'var(--error-ink)' : 'var(--text-muted)',
      }}
    >
      {t(`studio.level.status.${status}`)}
      {status === 'refused' && effective && (
        <> {t('studio.level.still', { level: t(`studio.level.level.${effective}`) })}</>
      )}
    </p>
  );
}

export function ModeMenu({
  store,
  onLevel,
  agent,
  compact,
  onClose,
  onMore,
}: {
  store: LevelChoice;
  onLevel?: (level: Level) => void;
  agent?: string;
  compact: boolean;
  onClose: () => void;
  onMore: () => void;
}) {
  const t = useT();
  const dialog = useDialog(onClose, compact);
  const name = agent || t('studio.level.yourAgent');
  const { proposed: picked, effective: now } = store;
  const busy = store.status === 'pending';
  return (
    <>
      {/* A click anywhere else closes the menu; on a phone the page dims behind it. */}
      <div
        aria-hidden="true"
        data-menu-catcher=""
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 49,
          background: compact ? 'var(--surface-scrim)' : 'transparent',
        }}
      />
      <div
        ref={dialog.ref}
        role="dialog"
        aria-modal={compact || undefined}
        aria-label={t('studio.level.choices')}
        tabIndex={-1}
        onKeyDown={dialog.onKeyDown}
        style={compact ? bottom : under}
      >
        <p
          style={{ ...small, color: 'var(--text-muted)', padding: 'var(--space-1) var(--space-2)' }}
        >
          {t('studio.level.menu.question', { agent: name })}
        </p>
        {!onLevel && (
          <p
            id={WHY}
            style={{ ...small, color: 'var(--text-muted)', paddingInline: 'var(--space-2)' }}
          >
            {store.where !== undefined
              ? t('studio.level.elsewhere', { where: store.where })
              : t('studio.level.needsSettings')}
          </p>
        )}
        {now === undefined && !busy && (
          <div
            role="status"
            style={{
              ...small,
              display: 'flex',
              gap: 'var(--space-2)',
              padding: 'var(--space-2) var(--space-3)',
              borderRadius: 'var(--radius-control)',
              background: 'var(--attention-tint)',
              color: 'var(--text-body)',
            }}
          >
            <span
              style={{
                display: 'inline-flex',
                paddingBlockStart: 2,
                color: 'var(--attention-ink)',
              }}
            >
              <Icon name="circle-alert" size="var(--icon-sm)" />
            </span>
            <span style={{ display: 'grid', justifyItems: 'start' }}>
              <span>
                {picked === undefined
                  ? t('studio.level.menu.unread')
                  : t('studio.level.menu.unloaded', { level: t(`studio.frame.level.${picked}`) })}
              </span>
              <Action onClick={() => window.location.reload()}>
                {t('studio.level.menu.reload')}
              </Action>
            </span>
          </div>
        )}
        <div style={{ display: 'grid', gap: 'var(--space-1)' }}>
          {MODE_ORDER.map((level) => (
            <ModeRow
              key={level}
              level={level}
              agent={name}
              now={level === now}
              picked={level === picked}
              busy={busy}
              why={onLevel ? undefined : WHY}
              onPick={
                onLevel &&
                (() => {
                  // Only the level saved and in effect has nothing left to do; a pick that was
                  // refused, or isn't saved yet, saves again, as the sheet's rows do.
                  if (level === picked && level === now && store.status === 'saved') onClose();
                  else onLevel(level);
                })
              }
            />
          ))}
        </div>
        <SaveLine store={store} />
        <div
          style={{
            ...small,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 'var(--space-2) var(--space-3)',
            paddingBlockStart: 'var(--space-3)',
            paddingInline: 'var(--space-1)',
            borderBlockStart: 'var(--border-width-hairline) solid var(--border-hairline)',
            color: 'var(--text-muted)',
          }}
        >
          <span
            style={{ display: 'grid', gap: 'var(--space-1)', flex: '1 1 auto', minInlineSize: 0 }}
          >
            <Said icon="shield-check">{t('studio.level.menu.always')}</Said>
            {now === 'auto' && store.neverAsk && (
              <Said icon="info">{t('studio.level.menu.neverAsk')}</Said>
            )}
          </span>
          <span style={{ color: 'var(--text-strong)' }}>
            <Action onClick={onMore}>{t('studio.level.menu.more')}</Action>
          </span>
        </div>
      </div>
    </>
  );
}
