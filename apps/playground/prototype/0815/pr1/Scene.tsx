// The built Prototype page in the real studio frame; all review records here are sample props.
import { useT } from '@buffcore/i18n/react';
import { useDarkMode } from '../../../../../packages/admin-shell/src/workbench/studio/frame/layout.ts';
import { StudioFrame } from '../../../../../packages/admin-shell/src/workbench/studio/frame/StudioFrame.tsx';
import { PrototypePage } from '../../../../../packages/admin-shell/src/workbench/studio/loop/PrototypePage.tsx';
import type { prototypeSample, State } from './data.ts';

const tap = () => {};
export function PR1Scene({
  state,
  appUrl,
  sample,
}: {
  state: State;
  appUrl?: string;
  sample: ReturnType<typeof prototypeSample>;
}) {
  const t = useT();
  const dark = useDarkMode();
  return (
    <StudioFrame
      product={sample.product}
      level="guide"
      page="prototype"
      rail={{ form: 'loop', stage: 'prototype' }}
      dark={dark}
      onDark={tap}
      onGo={tap}
      onPanel={tap}
      onSend={tap}
      appUrl={appUrl}
      agent={{
        name: sample.product.agent.name,
        about: t('studio.frame.page.prototype'),
        messages: [],
      }}
    >
      <PrototypePage
        sample={sample}
        home={{
          url: appUrl,
          product: sample.product.name,
          running: state !== 'stopped',
          source: state === 'missing' ? 'missing' : 'present',
          onDev: tap,
        }}
        view={{
          live: true,
          version: state === 'one-version' || state === 'no-right' ? 'v1' : '',
          focus: 'patient',
          data: 'full',
          step: 0,
          needsRight: state === 'no-right' ? 'approve' : undefined,
        }}
        onCompare={tap}
        onRecord={tap}
        onApprove={tap}
        onVersion={tap}
      />
    </StudioFrame>
  );
}
