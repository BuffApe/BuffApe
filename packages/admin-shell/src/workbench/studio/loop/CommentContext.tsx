import { useLocale, useT } from '@buffcore/i18n/react';
import { type ReactNode, useId, useState } from 'react';
import { Button } from '../../../components/Button.tsx';
import { captionText } from '../../../components/styles.ts';
import { TextField } from '../../../components/TextField.tsx';

export interface CommentContextInfo {
  stepName?: string;
  stepCount?: number;
  screenName?: string;
}

interface ContextProps extends CommentContextInfo {
  children?: ReactNode;
  screen: string;
  step: number;
  onContext: (screen: string, step: number) => void;
}

/** The canvas's words first; its identifiers are only needed when correcting the context. */
export function CommentContext(props: ContextProps) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const id = useId();
  return (
    <fieldset
      aria-label={t('studio.drawn.context')}
      style={{
        display: 'grid',
        gap: 'var(--space-2)',
        border: 0,
        margin: 0,
        padding: 0,
        minWidth: 0,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
        <ContextLine {...props} />
        <Button
          size="sm"
          variant="ghost"
          aria-expanded={editing}
          aria-controls={editing ? id : undefined}
          onClick={() => setEditing(!editing)}
        >
          {t(editing ? 'studio.drawn.contextDone' : 'studio.drawn.contextChange')}
        </Button>
      </div>
      {editing && (
        <div id={id} style={{ display: 'grid', gap: 'var(--space-2)' }}>
          <ContextFields {...props} />
          {props.children}
        </div>
      )}
    </fieldset>
  );
}

function ContextLine({
  step,
  stepName,
  stepCount,
  screenName,
}: CommentContextInfo & { step: number }) {
  const t = useT();
  const { locale } = useLocale();
  const number = new Intl.NumberFormat(locale);
  const place =
    stepCount && step < stepCount
      ? t('studio.drawn.stepOf', { n: number.format(step + 1), count: number.format(stepCount) })
      : t('studio.drawn.step', { n: number.format(step + 1) });
  return (
    <p style={{ ...captionText, margin: 0, flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
      {[screenName, stepName, place].filter(Boolean).join(' · ')}
    </p>
  );
}

function ContextFields({ screen, step, onContext }: ContextProps) {
  const t = useT();
  const { locale } = useLocale();
  return (
    <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <TextField
        label={t('studio.loop.proto.screenKey')}
        value={screen}
        onChange={(value) => onContext(value, step)}
      />
      <TextField
        label={t('studio.loop.proto.stepIndex')}
        type="number"
        min={0}
        value={new Intl.NumberFormat(locale, { useGrouping: false }).format(step)}
        onChange={(value) => onContext(screen, Math.max(0, Math.floor(Number(value) || 0)))}
      />
    </div>
  );
}
