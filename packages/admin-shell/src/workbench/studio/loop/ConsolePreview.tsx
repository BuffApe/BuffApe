import { useLocale, useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Button } from '../../../components/Button.tsx';
import type { Frame } from '../../../components/DeviceFrame.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { bodyText, captionText } from '../../../components/styles.ts';
import { appHomeUrl } from '../../../prototype/model.ts';
import { pageMode } from '../frame/layout.ts';
import { ConsoleScene } from '../frame/RealApp.tsx';
import type { ProtoView } from './protoView.ts';
import type { ProtoSample } from './types.ts';
import { useConsolePreview } from './useConsolePreview.ts';

const stack = { display: 'grid', gap: 'var(--space-3)', minInlineSize: 0 } as const;
type Status = 'missing' | 'loading' | 'unreachable' | 'ready';

/** A scene key is the existing source contract. Never substitute a sample console. */
export function ConsolePreview({
  scene,
  url,
  source,
  onRetry,
  frame,
  orientation,
}: {
  scene: string;
  url?: string;
  source?: ProtoSample['consoleRead'];
  onRetry?: () => void;
  frame?: Frame;
  orientation?: ProtoView['orientation'];
}) {
  const { locale } = useLocale();
  if (source?.pending) return <ConsoleMessage status="loading" readReason="loading" />;
  if (source?.failure)
    return <ConsoleMessage status="unreachable" readReason={source.failure} onRetry={onRetry} />;
  return scene ? (
    <KnownConsole
      key={`${scene}:${url}:${locale}:${pageMode()}`}
      scene={scene}
      url={url}
      onRetry={onRetry}
      frame={frame}
      orientation={orientation}
    />
  ) : (
    <ConsoleMessage status="missing" />
  );
}

function KnownConsole({
  scene,
  url,
  onRetry,
  frame,
  orientation,
}: {
  scene: string;
  url?: string;
  onRetry?: () => void;
  frame?: Frame;
  orientation?: ProtoView['orientation'];
}) {
  const t = useT();
  const preview = useConsolePreview(scene, url);
  return (
    <ConsoleMessage
      status={preview.status}
      scene={scene}
      onRetry={onRetry ?? preview.retry}
      onViewer={() =>
        window.open(appHomeUrl(url ?? '', undefined, scene), '_blank', 'noopener,noreferrer')
      }
    >
      {preview.status !== 'unreachable' && url !== '' && (
        <div
          ref={preview.ref}
          key={preview.attempt}
          hidden={preview.status !== 'ready'}
          onLoadCapture={preview.loaded}
          onErrorCapture={preview.failed}
        >
          <ConsoleScene
            scene={scene}
            url={url}
            frame={frame}
            orientation={orientation}
            title={t('studio.loop.console.frame')}
          />
        </div>
      )}
    </ConsoleMessage>
  );
}

function ConsoleMessage({
  status,
  scene,
  children,
  onRetry,
  onViewer,
  readReason,
}: {
  status: Status;
  scene?: string;
  children?: ReactNode;
  onRetry?: () => void;
  onViewer?: () => void;
  readReason?: 'loading' | 'timeout' | 'failed' | 'refused';
}) {
  const t = useT();
  const actionStyle = {
    whiteSpace: 'normal',
    height: 'auto',
    minBlockSize: 'var(--control-lg)',
    minInlineSize: 'var(--control-lg)',
    maxInlineSize: '100%',
    paddingBlock: 'var(--space-3)',
  } as const;
  return (
    <Panel title={t('studio.loop.proto.show.console')}>
      <section
        aria-busy={status === 'loading'}
        style={{ ...bodyText, ...stack, overflowWrap: 'anywhere' }}
      >
        <h2
          role={status === 'unreachable' ? 'alert' : 'status'}
          style={{ margin: 0, fontSize: 'var(--font-size-body-lg)' }}
        >
          {t(`studio.loop.console.status.${status}`)}
        </h2>
        <p style={{ margin: 0 }}>
          {t(
            readReason === 'refused'
              ? 'core.errors.forbidden'
              : readReason
                ? `studio.loop.console.read.${readReason}`
                : `studio.loop.console.reason.${status}`,
          )}
        </p>
        {scene && (
          <dl style={{ margin: 0 }}>
            <dt style={captionText}>{t('studio.loop.console.source')}</dt>
            <dd translate="no" style={{ margin: 0 }}>
              {scene}
            </dd>
          </dl>
        )}
        {children}
        {status === 'ready' && (
          <Button size="lg" style={actionStyle} onClick={onViewer}>
            {t('studio.loop.console.open')}
          </Button>
        )}
        {status === 'unreachable' && (
          <Button size="lg" style={actionStyle} onClick={onRetry}>
            {t('studio.loop.console.retry')}
          </Button>
        )}
      </section>
    </Panel>
  );
}
