// Draft P3's studio around the Content place: the studio's own frame, rail and agent panel, with
// Content as one more place in the rail (drawn through the rail's host entry until the build adds
// it to the studio's own places). A right-to-left scene sets `dir` and `lang` once, here.
import type { ReactNode } from 'react';
import { StudioPlaces } from '../../../packages/admin-shell/src/workbench/app/places.ts';
import { useDarkMode } from '../../../packages/admin-shell/src/workbench/studio/frame/layout.ts';
import { StudioFrame } from '../../../packages/admin-shell/src/workbench/studio/frame/StudioFrame.tsx';
import type { AgentMessage } from '../../../packages/admin-shell/src/workbench/studio/types.ts';
import { OwnLanguage, useP3T } from './content-p3-words.ts';
import { studioLater } from './studio-later-sample.ts';

const tap = () => {};

export function P3Studio({
  phone,
  rtl,
  talk,
  children,
}: {
  phone?: boolean;
  rtl?: boolean;
  talk: readonly AgentMessage[];
  children: ReactNode;
}) {
  const studio = (
    <OwnLanguage.Provider value={rtl ? 'ar' : undefined}>
      <Frame phone={phone} talk={talk}>
        {children}
      </Frame>
    </OwnLanguage.Provider>
  );
  return rtl ? (
    <div dir="rtl" lang="ar" style={{ height: '100%' }}>
      {studio}
    </div>
  ) : (
    studio
  );
}

function Frame({
  phone,
  talk,
  children,
}: {
  phone?: boolean;
  talk: readonly AgentMessage[];
  children: ReactNode;
}) {
  const t = useP3T();
  const dark = useDarkMode();
  const product = studioLater.product;
  return (
    <StudioPlaces
      state={{
        product: { name: product.name, branch: product.branch },
        agents: { file: null, found: [] },
        stack: { state: 'stopped', app: '', admin: '', api: '' },
        runs: {},
        seeds: [],
      }}
      rail={{ entries: [{ id: 'content', label: t('p3.place'), icon: 'file-text' }] }}
      parts={{ page: [{ id: 'content', draw: () => children }] }}
      opened={{ place: 'page', id: 'content' }}
      page="extension"
    >
      <StudioFrame
        product={product}
        level="guide"
        rail={{ form: 'places' }}
        page="extension"
        layout={phone ? 'narrow' : undefined}
        dark={dark}
        onGo={tap}
        onDark={tap}
        onLevel={tap}
        onPanel={tap}
        onSend={tap}
        agent={{ name: product.agent.name, about: t('p3.place'), messages: talk }}
      >
        {null}
      </StudioFrame>
    </StudioPlaces>
  );
}
