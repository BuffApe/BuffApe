import { useT } from '@buffcore/i18n/react';
import { type RefObject, useEffect } from 'react';
import { PHONE_BELOW, useNarrow } from '../../../use-narrow.ts';
import { heartWin } from '../community/heart-api.ts';
import { ReportThis } from '../community/ReportThis.tsx';
import { useErrorShown } from '../community/usage-api.ts';
import { type AppStatus, PrototypeUnavailable } from './PrototypeUnavailable.tsx';
import type { FrameCause } from './prototype-bridge.ts';

export function PrototypeAppFrame({
  frame,
  url,
  href,
  product,
  ready,
  failure,
  recoverable,
  onDev,
  cause,
  enlarged,
  fill,
}: {
  frame: RefObject<HTMLIFrameElement | null>;
  url: string;
  href: string;
  product: string;
  ready: boolean;
  failure?: AppStatus;
  recoverable?: boolean;
  onDev?: () => void;
  cause?: FrameCause;
  enlarged?: boolean;
  fill?: boolean;
}) {
  const t = useT();
  const narrow = useNarrow(PHONE_BELOW);
  // The person's app opened in the preview: the heart's one nudge (C4).
  useEffect(() => {
    if (ready && !failure) heartWin();
  }, [ready, failure]);
  useErrorShown(failure && 'preview', 'failed');
  const unavailable = failure ? (
    <PrototypeUnavailable
      status={failure}
      product={product}
      href={href}
      cause={cause}
      onDev={onDev}
      quiet={fill}
    />
  ) : null;
  const report = failure && <ReportThis area="preview" code="failed" />;
  if (failure && !recoverable)
    return (
      <>
        {unavailable}
        {report}
      </>
    );
  return (
    <>
      {unavailable}
      {report}
      {!ready && !failure && (
        <p role="status" style={{ margin: 0, padding: fill ? 'var(--space-4)' : undefined }}>
          {t('studio.prototype.status.loading')}
        </p>
      )}
      <iframe
        key={url}
        ref={frame}
        title={t('studio.prototype.app', { name: product })}
        data-prototype-home
        src={url}
        sandbox="allow-scripts allow-same-origin"
        referrerPolicy="no-referrer"
        aria-hidden={!ready}
        tabIndex={ready ? 0 : -1}
        style={{
          display: failure ? 'none' : 'block',
          opacity: ready ? 1 : 0,
          pointerEvents: ready ? 'auto' : 'none',
          inlineSize: '100%',
          blockSize: fill
            ? '100%'
            : enlarged || narrow
              ? 'clamp(calc(var(--space-6) * 8), 38dvh, calc(var(--space-6) * 14))'
              : 'clamp(calc(var(--space-6) * 6), 22dvh, calc(var(--space-6) * 10))',
          border: fill ? 0 : 'var(--border-width-hairline) solid var(--border-control)',
          borderRadius: fill ? undefined : 'var(--radius-panel)',
          boxSizing: 'border-box',
        }}
      />
    </>
  );
}
