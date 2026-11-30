// PreviewFrame: the product's real web app inside the console, as people will see it.
import { createPreviewToken, PREVIEW_FRAME_PREFIX } from '@buffcore/contracts/content';
import { useT } from '@buffcore/i18n/react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useAdmin } from '../admin-context.ts';
import { DeviceFrame } from './DeviceFrame.tsx';
import { Select } from './Select.tsx';
import { EmptyState, ErrorState, Loading } from './states.tsx';

type Device = 'phone' | 'tablet';

export interface PreviewFrameProps {
  /** Show this content set's drafts in place of what is live. */
  setId?: string;
  /** Show the app as this test profile. */
  profileId?: string;
  /** Where in the app to open, e.g. `/settings`; the app's start by default. */
  path?: `/${string}`;
  /** The device it starts in; the operator can switch. */
  device?: Device;
}

/** A token lasts 15 minutes: a new one after 13, and the app reloads with it at `path`. */
const RENEW_MS = 13 * 60_000;

/**
 * The app (`appUrl`) in a phone or tablet frame, acting as the operator's own user with no
 * account data: it shows a set's drafts and a test profile when given, and only reads. The token
 * reaches the app as the frame's name (`ape-preview:<token>`), never in a URL; the app keeps it
 * in memory and clears the name.
 */
export function PreviewFrame({
  setId,
  profileId,
  path = '/',
  device = 'phone',
}: PreviewFrameProps) {
  const t = useT();
  const { api, appUrl } = useAdmin();
  const [frame, setFrame] = useState<Device>(device);
  const body = { ...(setId ? { setId } : {}), ...(profileId ? { profileId } : {}) };
  const token = useQuery({
    queryKey: [createPreviewToken.method, createPreviewToken.path, body],
    queryFn: () => api.call(createPreviewToken, { body }),
    enabled: Boolean(appUrl),
    refetchInterval: RENEW_MS,
    refetchIntervalInBackground: true,
    // Renewed only on the timer, and forgotten once no frame shows it.
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
  });

  if (!appUrl) return <EmptyState icon="info" title={t('admin.preview.noApp')} />;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      <Select
        label={t('admin.preview.device')}
        labelHidden
        size="sm"
        value={frame}
        onChange={(value) => setFrame(value === 'tablet' ? 'tablet' : 'phone')}
        options={[
          { value: 'phone', label: t('admin.preview.device.phone') },
          { value: 'tablet', label: t('admin.preview.device.tablet') },
        ]}
        style={{ alignSelf: 'flex-start' }}
      />
      {token.error && <ErrorState error={token.error} onRetry={() => void token.refetch()} />}
      {token.data ? (
        <DeviceFrame
          src={`${appUrl.replace(/\/+$/, '')}${path}`}
          name={`${PREVIEW_FRAME_PREFIX}${token.data.token}`}
          frame={frame}
          title={t('admin.preview.title')}
        />
      ) : (
        token.isPending && <Loading label={t('admin.preview.loading')} />
      )}
    </div>
  );
}
