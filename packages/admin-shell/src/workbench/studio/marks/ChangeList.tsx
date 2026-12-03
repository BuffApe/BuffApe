// The change list, riding on the chat's box while there are marks: every mark with its number,
// kind, screen and device (a click shows it), its note and Remove; Clear all; the box for anything
// else; and one Send that takes them all as one message.
import { useT } from '@buffcore/i18n/react';
import type { CSSProperties } from 'react';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { IconButton } from '../../../components/IconButton.tsx';
import { captionText } from '../../../components/styles.ts';
import { TextArea } from '../../../components/TextArea.tsx';
import type { ControlledAgent } from '../frame/panelControls.ts';
import { KIND_ICON, MarkNumber } from './MarkNumber.tsx';
import { type Mark, type MarkSheet, type MarksPage, marks } from './marks.ts';
import { markWhat, markWhere } from './marks-message.ts';
import { NOTE } from './PinNote.tsx';
import { useSendMarks } from './useSendMarks.ts';

/** What the person says besides the marks: one message's words stay well inside its limit. */
const MORE = 2_000;

function MarkItem({ sheet, mark, n }: { sheet: string; mark: Mark; n: number }) {
  const t = useT();
  return (
    <li data-mark={n} style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', minWidth: 0 }}>
        <MarkNumber n={n} />
        <Icon name={KIND_ICON[mark.kind]} size="var(--icon-sm)" />
        <button
          type="button"
          aria-label={t('studio.marks.mark.show', { n })}
          onClick={() => marks.show(sheet, mark.id)}
          style={{
            flex: 1,
            minWidth: 0,
            minBlockSize: 'var(--target)',
            display: 'grid',
            alignContent: 'center',
            padding: 0,
            border: 0,
            background: 'transparent',
            textAlign: 'start',
            cursor: 'pointer',
            fontFamily: 'var(--font-body)',
          }}
        >
          <strong
            style={{
              color: 'var(--text-strong)',
              fontSize: 'var(--font-size-label)',
              overflowWrap: 'anywhere',
            }}
          >
            {markWhat(mark, t)}
          </strong>
          <span style={captionText}>{markWhere(mark, t)}</span>
        </button>
        <IconButton
          icon="trash-2"
          size="sm"
          label={t('studio.marks.mark.remove', { n })}
          onClick={() => marks.remove(sheet, mark.id)}
        />
      </div>
      <TextArea
        label={t('studio.marks.mark.note', { n })}
        labelHidden
        rows={2}
        maxLength={NOTE}
        value={mark.note}
        onChange={(note) => marks.update(sheet, mark.id, { note })}
      />
    </li>
  );
}

const tray: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr)',
  gap: 'var(--space-3)',
  minInlineSize: 0,
  padding: 'var(--space-3) var(--space-4)',
  borderBlockStart: 'var(--border-width-hairline) solid var(--border-hairline)',
  background: 'var(--surface-page)',
  overflowWrap: 'anywhere',
};

export function ChangeList({
  agent,
  page,
  sheet,
}: {
  agent: ControlledAgent;
  page: MarksPage;
  sheet: MarkSheet;
}) {
  const t = useT();
  const turn = agent.turn;
  const { send, shooting, missing, ready } = useSendMarks(page, sheet, turn?.composer);
  const why =
    turn?.blockingReason ?? (turn?.unready ? t('studio.frame.turn.agentNotReadyWhy') : '');
  return (
    <section aria-label={t('studio.marks.changes.label')} data-change-list style={tray}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
        <h2
          style={{
            margin: 0,
            flex: 1,
            fontSize: 'var(--font-size-body)',
            color: 'var(--text-strong)',
          }}
        >
          {t('studio.marks.changes', { count: sheet.marks.length })}
        </h2>
        <Button size="sm" variant="ghost" onClick={() => marks.clear(page.key)}>
          {t('studio.marks.clear')}
        </Button>
      </div>
      <p style={{ ...captionText, margin: 0 }}>
        {t('studio.marks.changes.lead', { agent: agent.name })}
      </p>
      <ol
        style={{
          listStyle: 'none',
          margin: 0,
          padding: 0,
          display: 'grid',
          gap: 'var(--space-4)',
          maxBlockSize: '40dvh',
          overflow: 'auto',
        }}
      >
        {sheet.marks.map((mark, i) => (
          <MarkItem key={mark.id} sheet={page.key} mark={mark} n={i + 1} />
        ))}
      </ol>
      <TextArea
        label={t('studio.marks.more')}
        labelHidden
        rows={1}
        maxLength={MORE}
        placeholder={t('studio.marks.morePlaceholder')}
        value={sheet.more}
        onChange={(more) => marks.more(page.key, more)}
      />
      {missing > 0 && (
        <Banner
          tone="error"
          action={
            <Button size="sm" variant="secondary" disabled={!!why} onClick={() => void send(true)}>
              {t('studio.marks.withoutPictures')}
            </Button>
          }
        >
          {t('studio.marks.shotFailed', { count: missing })}
        </Banner>
      )}
      <Button
        icon="send"
        fullWidth
        loading={shooting}
        disabled={!ready || !!why}
        title={why || undefined}
        onClick={() => void send()}
      >
        {shooting
          ? t('studio.marks.shooting')
          : t('studio.marks.send', { count: sheet.marks.length, agent: agent.name })}
      </Button>
      <p style={{ ...captionText, margin: 0 }}>
        {why || t('studio.marks.sendNote', { agent: agent.name })}
      </p>
    </section>
  );
}
