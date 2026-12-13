// The pieces inside the report sheet (C9), as the approved draft draws them: the captured tab with
// boxes drawn to hide parts, the paste fallback, the details list with each line removable, and the
// last agent turn shown in full.
import type { ReportDetail } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { type CSSProperties, useRef, useState } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Disclosure } from '../../../components/Disclosure.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { IconButton } from '../../../components/IconButton.tsx';
import { bodyText, captionText, monoText } from '../../../components/styles.ts';
import { boxFrom, type HideBox } from './report-picture.ts';

const label: CSSProperties = {
  ...captionText,
  margin: 0,
  color: 'var(--text-strong)',
  fontWeight: 'var(--weight-bold)',
};
const note: CSSProperties = { ...captionText, fontWeight: 'var(--weight-regular)', margin: 0 };
const hide: CSSProperties = {
  position: 'absolute',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: 'var(--text-strong)',
  color: 'var(--text-inverse)',
  borderRadius: 'var(--radius-control)',
  outline: 'var(--border-width-control) dashed var(--brand-solid)',
  outlineOffset: 'var(--border-width-control)',
};
const percent = (value: number) => `${value * 100}%`;

/** The captured tab, with the person's boxes; drawing a box is one drag over the picture. */
export function ReportPicture({
  src,
  boxes,
  onBox,
  onRemove,
}: {
  src: string;
  boxes: readonly HideBox[];
  onBox: (box: HideBox) => void;
  onRemove: () => void;
}) {
  const t = useT();
  const [drawing, setDrawing] = useState(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  return (
    <section style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <h3 style={label}>{t('studio.report.picture')}</h3>
      <p style={note}>
        {t(drawing ? 'studio.report.picture.drawing' : 'studio.report.picture.note')}
      </p>
      <div
        data-report-picture=""
        style={{
          position: 'relative',
          border: 'var(--border-width-hairline) solid var(--border-default)',
          borderRadius: 'var(--radius-control)',
          overflow: 'hidden',
          cursor: drawing ? 'crosshair' : undefined,
          touchAction: drawing ? 'none' : undefined,
        }}
        onPointerDown={(event) => {
          if (drawing) start.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerUp={(event) => {
          if (!drawing || !start.current) return;
          const box = boxFrom(event.currentTarget.getBoundingClientRect(), start.current, {
            x: event.clientX,
            y: event.clientY,
          });
          start.current = null;
          setDrawing(false);
          if (box.w > 0.01 && box.h > 0.01) onBox(box);
        }}
      >
        <img
          src={src}
          alt={t('studio.report.picture.alt')}
          draggable={false}
          style={{ display: 'block', inlineSize: '100%' }}
        />
        {boxes.map((box) => (
          <span
            key={`${box.x}-${box.y}-${box.w}-${box.h}`}
            style={{
              ...hide,
              insetBlockStart: percent(box.y),
              insetInlineStart: percent(box.x),
              inlineSize: percent(box.w),
              blockSize: percent(box.h),
            }}
          >
            <span style={{ ...captionText, color: 'inherit' }}>
              {t('studio.report.picture.hidden')}
            </span>
          </span>
        ))}
      </div>
      <span style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
        <Button size="sm" variant="secondary" icon="pencil" onClick={() => setDrawing(true)}>
          {t('studio.report.picture.box')}
        </Button>
        <Button size="sm" variant="ghost" icon="x" onClick={onRemove}>
          {t('studio.report.picture.remove')}
        </Button>
      </span>
    </section>
  );
}

/** Pasting or attaching a picture, when the tab could not be captured. */
export function PastePicture({
  refused,
  onFile,
}: {
  refused: boolean;
  onFile: (file: File) => void;
}) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  return (
    <section style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <h3 style={label}>{t('studio.report.picture')}</h3>
      <div
        data-report-paste=""
        onPaste={(event) => {
          const file = event.clipboardData.files[0];
          if (file) onFile(file);
        }}
        style={{
          display: 'grid',
          justifyItems: 'center',
          gap: 'var(--space-2)',
          padding: 'var(--space-5)',
          border: 'var(--border-width-control) dashed var(--border-default)',
          borderRadius: 'var(--radius-control)',
          color: 'var(--text-muted)',
        }}
      >
        <Icon name="image" size="var(--icon-lg)" />
        <p style={{ ...bodyText, margin: 0 }}>
          {t(refused ? 'studio.report.paste.refused' : 'studio.report.paste')}
        </p>
        <Button size="sm" variant="secondary" icon="upload" onClick={() => input.current?.click()}>
          {t('studio.report.paste.attach')}
        </Button>
        <input
          ref={input}
          type="file"
          accept="image/png"
          hidden
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (file) onFile(file);
          }}
        />
      </div>
    </section>
  );
}

/** The details, each removable; a removed line is gone from the list and from what is sent. */
export function DetailsList({
  details,
  onRemove,
}: {
  details: readonly ReportDetail[];
  onRemove: (key: string) => void;
}) {
  const t = useT();
  const shown = details.filter((d) => !d.removed && d.key !== 'turn');
  return (
    <Disclosure summary={t('studio.report.details', { count: shown.length })}>
      <p style={note}>{t('studio.report.details.note')}</p>
      <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
        {shown.map(({ key, value }) => {
          const name = t(`studio.report.detail.${key}`);
          return (
            <li
              key={key}
              style={{
                display: 'flex',
                gap: 'var(--space-2)',
                alignItems: 'center',
                paddingBlock: 'var(--space-1)',
                borderBlockEnd: 'var(--border-width-hairline) solid var(--border-hairline)',
              }}
            >
              <span style={{ flex: 1, minInlineSize: 0, display: 'grid' }}>
                <span style={captionText}>{name}</span>
                <span style={{ ...monoText, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>
                  {value}
                </span>
              </span>
              <IconButton
                icon="x"
                size="sm"
                label={t('studio.report.details.remove', { line: name })}
                onClick={() => onRemove(key)}
              />
            </li>
          );
        })}
      </ul>
    </Disclosure>
  );
}

/** The turn as the server will send it (`asked: …` then `answered: …`), split for its two blocks. */
export function splitTurn(value: string): { asked: string; answered: string } {
  const [asked = '', answered = ''] = value.split(/\n\nanswered: /);
  return { asked: asked.replace(/^asked: /, ''), answered };
}

export function LastTurn({ value, agent }: { value: string; agent: string }) {
  const t = useT();
  const { asked, answered } = splitTurn(value);
  const block: CSSProperties = {
    ...bodyText,
    margin: 0,
    padding: 'var(--space-3)',
    background: 'var(--surface-sunken)',
    borderRadius: 'var(--radius-control)',
    whiteSpace: 'pre-wrap',
  };
  return (
    <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <span style={captionText}>{t('studio.report.turn.asked')}</span>
      <p style={block}>{asked}</p>
      <span style={captionText}>{t('studio.report.turn.answered', { agent })}</span>
      <p style={block}>{answered}</p>
    </div>
  );
}
