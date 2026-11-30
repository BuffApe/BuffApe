import { useLocale, useT } from '@buffcore/i18n/react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Button } from '../../components/Button.tsx';
import { Panel } from '../../components/Panel.tsx';
import { bodyText } from '../../components/styles.ts';
import { TextArea } from '../../components/TextArea.tsx';
import type { codingPrerequisite } from './work.ts';

const stack = { display: 'grid', gap: 'var(--space-3)', minInlineSize: 0 } as const;
const button = {
  whiteSpace: 'normal',
  height: 'auto',
  minBlockSize: 'var(--control-lg)',
  minInlineSize: 'var(--control-lg)',
  maxInlineSize: '100%',
  paddingBlock: 'var(--space-3)',
} as const;
interface Props {
  change?: string;
  title?: string;
  prerequisite: ReturnType<typeof codingPrerequisite>;
  canBuild: boolean;
  build?: ReactNode;
  composer: boolean;
  onCompose: () => void;
  onClear: () => void;
  onPrototype?: () => void;
  onSend?: (text: string) => unknown;
  mergePreview?: ReactNode;
}

/** The approved prerequisite and composer drawing, over served facts and callbacks. */
export function WorkPreparation(props: Props) {
  const t = useT();
  const { locale } = useLocale();
  const [draft, setDraft] = useState('');
  const [phase, setPhase] = useState<'idle' | 'sending' | 'sent'>('idle');
  const sending = useRef(false);
  const sent = phase === 'sent';
  useEffect(() => {
    if (!sent) return;
    const timer = window.setTimeout(() => setPhase('idle'), 2500);
    return () => window.clearTimeout(timer);
  }, [sent]);
  const { status, version } = props.prerequisite;
  const ready = props.canBuild;
  // A change with no screens is ready without a prototype: its own words, never a version.
  const words = 'noScreens' in props.prerequisite ? 'no-screens' : status;
  const number = new Intl.NumberFormat(locale);
  const newer = 'newer' in props.prerequisite ? props.prerequisite.newer : undefined;
  const reason =
    (props.build ? t('studio.work.next.onMain') : undefined) ??
    ('reason' in props.prerequisite ? props.prerequisite.reason : undefined) ??
    (newer !== undefined && version !== undefined
      ? t(newer ? 'studio.work.reason.newerSigned' : 'studio.work.reason.newer', {
          version: `v${number.format(version)}`,
          signed: number.format(newer?.signed ?? 0),
          needed: number.format(newer?.needed ?? 0),
        })
      : t(`studio.work.reason.${words}`));
  const identity = props.change && (
    <strong>
      <bdi translate="no">{props.change}</bdi>
      {props.title && <> · {props.title}</>}
    </strong>
  );
  const send = async () => {
    if (!ready || !draft.trim() || sending.current || !props.onSend) return;
    sending.current = true;
    setPhase('sending');
    let accepted = false;
    try {
      accepted = (await props.onSend(draft.trim())) === true;
      if (accepted) setDraft('');
    } finally {
      sending.current = false;
      setPhase(accepted ? 'sent' : 'idle');
    }
  };
  return (
    <section style={{ ...bodyText, ...stack, overflowWrap: 'anywhere' }}>
      <Panel title={t('studio.work.selected')}>
        <section style={stack} data-selected-change={props.change ?? ''}>
          {identity}
          {version !== undefined && (
            <span>
              {t('studio.work.version', { version: new Intl.NumberFormat(locale).format(version) })}
            </span>
          )}
          <strong role="status" data-prerequisite={status}>
            {t(`studio.work.status.${words}`)}
          </strong>
          <p id="work-prerequisite" style={{ margin: 0 }}>
            {reason}
          </p>
          {props.change && status !== 'ready' && (
            <Button
              size="lg"
              variant="secondary"
              style={button}
              disabled={!props.onPrototype}
              onClick={props.onPrototype}
            >
              {t('studio.work.open')}
            </Button>
          )}
          {props.change && (
            <Button size="lg" variant="secondary" style={button} onClick={props.onClear}>
              {t('studio.work.clear')}
            </Button>
          )}
          {props.mergePreview}
        </section>
      </Panel>
      {!props.composer &&
        (props.build ?? (
          <Button
            size="lg"
            style={button}
            disabled={!ready}
            aria-describedby="work-prerequisite"
            onClick={props.onCompose}
          >
            {t('studio.work.compose')}
          </Button>
        ))}
      {props.composer && (
        <Panel title={t('studio.work.composer')}>
          <section style={stack} data-composer-change={props.change ?? ''}>
            {identity}
            {!ready && <p style={{ margin: 0 }}>{reason}</p>}
            {ready && (
              <TextArea
                label={t('studio.work.message')}
                value={draft}
                onChange={(text) => {
                  setDraft(text);
                  if (sent) setPhase('idle');
                }}
              />
            )}
            <Button
              size="lg"
              style={button}
              variant={sent ? 'tonal' : 'primary'}
              disabled={!sent && (!ready || !draft.trim() || phase === 'sending' || !props.onSend)}
              aria-disabled={sent || undefined}
              aria-live="polite"
              aria-describedby="work-prerequisite"
              onClick={sent ? undefined : () => void send()}
            >
              {sent ? t('studio.work.sent') : t('studio.work.send')}
            </Button>
          </section>
        </Panel>
      )}
    </section>
  );
}
