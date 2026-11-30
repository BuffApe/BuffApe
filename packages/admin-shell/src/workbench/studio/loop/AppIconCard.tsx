// Brand's app icon: the picture at 128 px (the file, or a placeholder drawn in the page), Upload and
// Ask the agent. The browser looks at an upload first and says in a sentence what is wrong.
import { useT } from '@buffcore/i18n/react';
import { useRef, useState } from 'react';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { bodyText, captionText } from '../../../components/styles.ts';
import { useTx } from '../work/parts.tsx';
import { IconPlaceholder } from './IconPlaceholder.tsx';
import { type IconProblem, iconProblem, readBytes } from './icon-check.ts';
import { Path, row } from './parts.tsx';

export const ICON_FILE = 'design/app-icon.png';

export interface AppIconCardProps {
  /** The product's name (the placeholder's letter) and brand colour as `#rrggbb`. */
  name: string;
  color?: string;
  /** The icon file as an image address; without it the placeholder is drawn. */
  src?: string;
  /** An icon exists but its picture is not read yet (or could not be): draw no placeholder. */
  pending?: boolean;
  /** The server's one-sentence refusal of the last upload. */
  refused?: string;
  onUpload?: (file: File) => void;
  onAskIcon?: () => void;
}

export function AppIconCard({
  name,
  color,
  src,
  pending,
  refused,
  onUpload,
  onAskIcon,
}: AppIconCardProps) {
  const t = useT();
  const tx = useTx();
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<IconProblem | null>(null);
  const check = async (file: File | undefined) => {
    if (!file) return;
    // A file the browser cannot read is not a PNG to us.
    const found = await (file.type === 'image/png'
      ? readBytes(file).then(iconProblem)
      : Promise.resolve({ kind: 'notPng' as const })
    ).catch(() => ({ kind: 'notPng' as const }));
    setProblem(found);
    if (!found) onUpload?.(file);
  };
  const sentence = problem
    ? problem.kind === 'notPng'
      ? t('studio.start.icon.notPng')
      : problem.kind === 'tooBig'
        ? t('studio.start.icon.tooBig', { size: problem.megabytes })
        : t('studio.start.icon.wrongSize', { width: problem.width, height: problem.height })
    : refused;
  return (
    <Panel title={t('studio.start.icon.title')}>
      <div style={{ ...row, gap: 'var(--space-4)', alignItems: 'flex-start' }}>
        {src ? (
          <img
            src={src}
            alt={t('studio.start.icon.alt')}
            style={{
              inlineSize: '8rem',
              blockSize: '8rem',
              borderRadius: 'var(--radius-panel)',
              border: 'var(--border-width-hairline) solid var(--border-hairline)',
            }}
          />
        ) : pending ? (
          <div aria-hidden style={{ inlineSize: '8rem', blockSize: '8rem', flex: 'none' }} />
        ) : (
          <IconPlaceholder name={name} color={color} />
        )}
        <div style={{ display: 'grid', gap: 'var(--space-3)', flex: '1 1 14rem', minWidth: 0 }}>
          <p style={{ ...bodyText, margin: 0 }}>
            {tx('studio.start.icon.lead', { file: ICON_FILE })}
          </p>
          {!src && !pending && (
            <p style={{ ...bodyText, margin: 0, color: 'var(--text-muted)' }}>
              {t('studio.start.icon.placeholder')}
            </p>
          )}
          <span style={captionText}>{t('studio.start.icon.rules')}</span>
          <span style={row}>
            <Button variant="secondary" disabled={!onUpload} onClick={() => input.current?.click()}>
              {t('studio.start.icon.upload')}
            </Button>
            <Button icon="sparkles" variant="secondary" disabled={!onAskIcon} onClick={onAskIcon}>
              {t('studio.start.icon.ask')}
            </Button>
          </span>
          <input
            ref={input}
            type="file"
            accept="image/png"
            hidden
            data-testid="icon-file"
            onChange={(e) => {
              void check(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <Path>{ICON_FILE}</Path>
        </div>
      </div>
      {sentence && (
        <Banner tone="error" icon="circle-alert">
          {sentence}
        </Banner>
      )}
    </Panel>
  );
}
