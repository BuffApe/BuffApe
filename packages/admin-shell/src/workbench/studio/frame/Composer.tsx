import { useT } from '@buffcore/i18n/react';
import { type DragEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { Banner } from '../../../components/Banner.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { IconButton } from '../../../components/IconButton.tsx';
import { captionText } from '../../../components/styles.ts';
import { TextArea } from '../../../components/TextArea.tsx';
import type { ControlledAgent } from './panelControls.ts';
import { ReasonButton } from './ReasonButton.tsx';
import { Unready } from './TurnControls.tsx';
import { withTyped } from './useTurnDraft.ts';

interface ComposerProps {
  agent: ControlledAgent;
  simple?: boolean;
  focusComposer?: boolean;
  onSend?: (text: string) => unknown;
  onAttach?: (dropped?: DataTransfer) => void;
  onRemoveAttachment?: (id: string) => void;
}

function Attachments({ agent, onRemoveAttachment }: ComposerProps) {
  const t = useT();
  if (!agent.attachments?.length) return null;
  return (
    <ul
      aria-label={t('studio.drawn.attachments')}
      style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 'var(--space-2)' }}
    >
      {agent.attachments.map((item) => (
        <li
          key={item.id}
          style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center', minWidth: 0 }}
        >
          {item.kind === 'image' && item.src ? (
            <img
              src={item.src}
              alt={t('studio.drawn.image', { name: item.name })}
              style={{
                width: 'var(--space-10)',
                height: 'var(--space-10)',
                objectFit: 'cover',
                borderRadius: 'var(--radius-sm)',
              }}
            />
          ) : (
            <Icon name={item.kind === 'voice' ? 'play' : 'file-text'} />
          )}
          <span style={{ ...captionText, flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
            {t(`studio.drawn.${item.kind}`, { name: item.name })}
          </span>
          <IconButton
            disabled={!onRemoveAttachment}
            icon="x"
            size="sm"
            label={t('studio.drawn.remove', { name: item.name })}
            onClick={() => onRemoveAttachment?.(item.id)}
          />
        </li>
      ))}
    </ul>
  );
}

/** Files dropped on the composer go to onAttach, when it takes them. */
function dropFiles(onAttach: ComposerProps['onAttach']) {
  if (!onAttach) return {};
  const files = (event: DragEvent) => event.dataTransfer.types.includes('Files');
  return {
    onDragOver: (event: DragEvent) => {
      if (files(event)) event.preventDefault();
    },
    onDrop: (event: DragEvent) => {
      if (!files(event)) return;
      event.preventDefault();
      onAttach(event.dataTransfer);
    },
  };
}

function sendOnEnter(event: KeyboardEvent, send: () => void) {
  if (
    event.target instanceof HTMLTextAreaElement &&
    event.key === 'Enter' &&
    !event.shiftKey &&
    !event.nativeEvent.isComposing &&
    event.keyCode !== 229
  ) {
    event.preventDefault();
    send();
  }
}

function useDraft({ agent, onSend }: ComposerProps) {
  const [local, setLocal] = useState('');
  const [pending, setPending] = useState(false);
  const sending = useRef(false);
  const draft = agent.turn?.composer?.value ?? local;
  const setDraft = agent.turn?.composer?.onChange ?? setLocal;
  const send = () => {
    if (
      !draft.trim() ||
      sending.current ||
      agent.turn?.unready ||
      agent.turn?.sending ||
      agent.turn?.blockingReason ||
      !onSend
    )
      return;
    if (agent.running) return agent.turn?.composer?.onQueue?.();
    // The words leave the box at once; a refused send puts them back before anything typed since.
    // A served composer (agent.turn.composer) clears and restores its own draft.
    const words = draft;
    if (!agent.turn?.composer) setLocal('');
    const restore = () => {
      if (!agent.turn?.composer) setLocal((current) => withTyped(words, current));
    };
    const result = onSend(draft.trim());
    if (!(result instanceof Promise)) return result === false ? restore() : undefined;
    sending.current = true;
    setPending(true);
    void result
      .then((result) => {
        if (result === false) restore();
      }, restore)
      .finally(() => {
        sending.current = false;
        setPending(false);
      });
  };
  return { draft, setDraft, send, pending };
}

export function Composer(props: ComposerProps) {
  return <ComposerView {...props} model={useComposer(props)} />;
}

/** Keep the draft and the last consumed focus request when the panel is closed. */
export function useComposer(props: ComposerProps) {
  const { agent, focusComposer, simple } = props;
  const draft = useDraft(props);
  const root = useRef<HTMLDivElement>(null);
  const focus = agent.turn?.composer?.focus;
  const lastFocus = useRef<number>(undefined);
  useEffect(() => {
    if (!focus || (!simple && focusComposer === false)) lastFocus.current = undefined;
    if (focus && focus !== lastFocus.current && focusComposer !== false) {
      root.current?.querySelector('textarea')?.focus();
      lastFocus.current = focus;
    }
  }, [focus, focusComposer, simple]);
  return { ...draft, root };
}

export function ComposerView({
  model,
  ...props
}: ComposerProps & { model: ReturnType<typeof useComposer> }) {
  const { agent } = props;
  const { draft, setDraft, send, pending, root } = model;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: delegates only the child textarea's keys; TextArea has no key prop
    <div
      ref={root}
      onKeyDown={(event) => sendOnEnter(event, send)}
      {...dropFiles(props.onAttach)}
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr)',
        minInlineSize: 0,
        overflowWrap: 'anywhere',
        gap: 'var(--space-2)',
        padding: 'var(--space-3) var(--space-4)',
        borderBlockStart: 'var(--border-width-hairline) solid var(--border-hairline)',
        background: 'var(--surface-page)',
      }}
    >
      <ComposerFields {...props} draft={draft} setDraft={setDraft} />
      <ComposerActions
        {...props}
        agent={pending ? { ...agent, running: true } : agent}
        send={send}
      />
    </div>
  );
}

function ComposerActions({ agent, onAttach, send, simple }: ComposerProps & { send: () => void }) {
  const t = useT();
  const attachable = !!(onAttach || agent.attachments || agent.attachmentError);
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-2)',
        flexWrap: 'wrap',
        minInlineSize: 0,
      }}
    >
      {attachable && (
        <IconButton
          disabled={!onAttach}
          icon="plus"
          size="sm"
          label={t('studio.drawn.attach')}
          onClick={() => onAttach?.()}
        />
      )}
      <span
        style={{
          ...captionText,
          flex: attachable ? '1 1 8rem' : 1,
          minInlineSize: 0,
          fontWeight: 'var(--weight-regular)',
        }}
      >
        {agent.note ?? t('studio.frame.panel.hint')}
      </span>
      <ReasonButton
        size={simple ? 'md' : 'sm'}
        variant={simple ? 'secondary' : undefined}
        style={{ flexShrink: 0 }}
        icon="send"
        onClick={send}
        disabled={agent.running || agent.turn?.sending || undefined}
        why={
          agent.turn?.blockingReason ??
          (agent.turn?.unready ? t('studio.frame.turn.agentNotReadyWhy') : undefined)
        }
      >
        {t('studio.frame.panel.send')}
      </ReasonButton>
    </div>
  );
}

function ComposerFields({
  agent,
  draft,
  setDraft,
  ...props
}: ComposerProps & { draft: string; setDraft: (text: string) => void }) {
  const t = useT();
  return (
    <>
      {agent.turn?.unready && <Unready agent={agent.name} turn={agent.turn} />}
      <Attachments {...props} agent={agent} />
      {agent.turn?.composer?.context && (
        <p style={{ ...captionText, margin: 0 }}>{agent.turn.composer.context}</p>
      )}
      {agent.attachmentError && (
        <Banner tone="error">{t(`studio.drawn.${agent.attachmentError}`)}</Banner>
      )}
      {agent.attachmentMessage && <Banner tone="error">{agent.attachmentMessage}</Banner>}
      <TextArea
        label={t('studio.frame.panel.about', { page: agent.about })}
        value={agent.turn?.composer?.queued ? '' : draft}
        disabled={agent.turn?.composer?.queued || !!agent.turn?.blockingReason}
        onChange={setDraft}
        placeholder={t('studio.frame.panel.placeholder')}
        rows={2}
        autoGrow
      />
    </>
  );
}
