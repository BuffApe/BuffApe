import { useT } from '@buffcore/i18n/react';
import { type PointerEvent, useRef, useState } from 'react';
import { Button } from '../../../components/Button.tsx';
import { IconButton } from '../../../components/IconButton.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { captionText } from '../../../components/styles.ts';
import { TextArea } from '../../../components/TextArea.tsx';
import type { PrototypeComment } from '../../app/prototype.ts';
import { AreaFields, AreaSummary } from './CommentArea.tsx';
import { CommentContext, type CommentContextInfo } from './CommentContext.tsx';
import { row } from './parts.tsx';
import { ReasonButton } from './ReasonButton.tsx';
import type { ProtoSample } from './types.ts';

interface CommentCardProps {
  proto: ProtoSample;
  text: string;
  step?: number;
  context?: CommentContextInfo;
  onContext?: (screen: string, step: number) => void;
  area?: PrototypeComment['area'];
  onArea?: (area: PrototypeComment['area']) => void;
  onComment?: (comment: PrototypeComment) => void;
}

/** The canvas supplies the screen and step; the person draws an area and writes. */
export function CommentCard(props: CommentCardProps) {
  const { proto, text, step, onComment, onContext, context } = props;
  const t = useT();
  const c = proto.comment;
  const [draft, setDraft] = useState(text);
  const [localArea, setLocalArea] = useState({ x: 0, y: 0, w: 100, h: 100 });
  const area = props.area ?? localArea;
  const setArea = props.onArea ?? setLocalArea;
  const live = !!onContext;
  const canSend = !!onComment;
  const valid = draft.trim() && c.screen && validArea(area);
  return (
    <Panel
      title={live ? t('studio.drawn.comment') : <CommentTitle comment={c} />}
      action={
        <IconButton
          icon="x"
          label={t('studio.loop.proto.discard')}
          size="sm"
          onClick={() => setDraft('')}
        />
      }
    >
      {onContext && (
        <CommentContext {...context} screen={c.screen} step={step ?? 0} onContext={onContext}>
          <AreaFields area={area} onChange={setArea} />
        </CommentContext>
      )}
      <TextArea
        label={
          live
            ? t('studio.drawn.write')
            : t('studio.loop.proto.commentOn', { component: c.component })
        }
        value={canSend ? draft : text}
        onChange={setDraft}
        rows={4}
        placeholder={t('studio.loop.proto.commentPlaceholder')}
      />
      {canSend && <AreaSummary area={area} />}
      <CommentSend
        live={canSend}
        valid={!!valid}
        onSend={() => onComment?.({ text: draft.trim(), screen: c.screen, step: step ?? 0, area })}
      />
    </Panel>
  );
}

export function Pin({ n }: { n: number }) {
  return (
    <span
      aria-hidden="true"
      style={{
        width: 'var(--space-6)',
        height: 'var(--space-6)',
        borderRadius: 'var(--radius-pill)',
        background: 'var(--brand-solid)',
        color: 'var(--brand-on-solid)',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: 'var(--font-size-caption)',
        fontWeight: 'var(--weight-bold)',
      }}
    >
      {n}
    </span>
  );
}

function validArea(area: PrototypeComment['area']) {
  return area.w > 0 && area.h > 0 && area.x + area.w <= 100 && area.y + area.h <= 100;
}

const point = (event: PointerEvent<HTMLButtonElement>) => {
  const rect = event.currentTarget.getBoundingClientRect();
  const percent = (value: number) => Math.max(0, Math.min(100, value * 100));
  return {
    x: percent((event.clientX - rect.left) / rect.width),
    y: percent((event.clientY - rect.top) / rect.height),
  };
};

/** Overlay only in comment mode: the cross-origin app never needs to expose its DOM. */
export function AreaPicker({
  area,
  onArea,
}: {
  area: PrototypeComment['area'];
  onArea: (area: PrototypeComment['area']) => void;
}) {
  const t = useT();
  const start = useRef<{ x: number; y: number } | undefined>(undefined);
  return (
    <Button
      variant="ghost"
      aria-label={t('studio.loop.proto.selectArea')}
      style={{
        position: 'absolute',
        inset: 0,
        height: '100%',
        width: '100%',
        padding: 0,
        background: 'transparent',
        border: 0,
        cursor: 'crosshair',
        touchAction: 'none',
      }}
      onClick={(event) => {
        if (event.detail === 0) onArea({ x: 0, y: 0, w: 100, h: 100 });
      }}
      onPointerDown={(event) => {
        start.current = point(event);
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }}
      onPointerUp={(event) => {
        const from = start.current;
        start.current = undefined;
        if (!from) return;
        const to = point(event);
        const box = {
          x: Math.min(from.x, to.x),
          y: Math.min(from.y, to.y),
          w: Math.abs(from.x - to.x),
          h: Math.abs(from.y - to.y),
        };
        if (validArea(box)) onArea(box);
      }}
    >
      <AreaOutline area={area} />
    </Button>
  );
}

function CommentTitle({ comment: c }: { comment: ProtoSample['comment'] }) {
  const t = useT();
  return (
    <span style={row}>
      <Pin n={1} />
      <span translate="no">{c.component}</span>
      <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
        {t('studio.loop.proto.commentIn', { screen: c.screen })}
      </span>
    </span>
  );
}

function AreaOutline({ area }: { area: PrototypeComment['area'] }) {
  return (
    <span
      style={{
        position: 'absolute',
        pointerEvents: 'none',
        insetInlineStart: `${area.x}%`,
        insetBlockStart: `${area.y}%`,
        width: `${area.w}%`,
        height: `${area.h}%`,
        border: 'var(--border-width-control) solid var(--brand-solid)',
        boxSizing: 'border-box',
      }}
    />
  );
}

function CommentSend({
  live,
  valid,
  onSend,
}: {
  live: boolean;
  valid: boolean;
  onSend: () => void;
}) {
  const t = useT();
  const disabled = !onSend || (live && !valid);
  return (
    <>
      <ReasonButton
        size="sm"
        icon="git-branch"
        disabled={disabled}
        why={live && !valid ? t('studio.loop.design.why.comment') : undefined}
        onClick={onSend}
      >
        {t(live ? 'studio.loop.proto.sendComment' : 'studio.loop.proto.makeDraft')}
      </ReasonButton>
      <span style={captionText}>
        {t(live ? 'studio.loop.proto.recordHelp' : 'studio.loop.proto.draftHelp')}
      </span>
    </>
  );
}
