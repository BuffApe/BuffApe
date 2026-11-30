import {
  type HostPartSources,
  hostPartSourcesSchema,
  type StudioState,
  type Viewer,
  viewerSchema,
} from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Panel } from '../../components/Panel.tsx';
import { Loading } from '../../components/states.tsx';
import { bodyText } from '../../components/styles.ts';
import type { StudioPage } from '../studio/types.ts';
import { loadHostPart } from './host-part-loader.ts';
import { type HostParts, StudioPlaces } from './places.ts';

/** Loading and failures remain local to one existing place. */
export function HostPartModule({
  source,
  viewer,
  place,
}: {
  source: string;
  viewer: Viewer;
  place: keyof HostPartSources;
}) {
  const t = useT();
  const names = {
    'top.end': 'host.place.machine',
    'agents.end': 'studio.frame.page.agents',
    'top.below': 'host.place.usage',
    'setup.end': 'host.place.setup',
    'issues.top': 'host.place.issues',
  };
  const element = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  useEffect(() => {
    let active = true;
    // biome-ignore lint/suspicious/noConfusingVoidType: follows the host mount contract.
    let cleanup: void | (() => void);
    const target = element.current;
    setStatus('loading');
    void loadHostPart(source)
      .then((module) => {
        if (!active || !target) return;
        cleanup = module.mount(target, viewer);
        setStatus('ready');
      })
      .catch(() => {
        if (!active) return;
        target?.replaceChildren();
        setStatus('failed');
      });
    return () => {
      active = false;
      try {
        cleanup?.();
      } catch {
        /* A broken host must not break the studio. */
      }
      target?.replaceChildren();
    };
  }, [source, viewer]);
  return (
    <>
      {status === 'loading' && <Loading />}
      {status === 'failed' && <HostPartFailed name={t(names[place])} />}
      <div ref={element} />
    </>
  );
}

/** The adapter owns this note even when the host module never loads. */
export function HostPartFailed({ name }: { name: string }) {
  const t = useT();
  return (
    <Panel title={name}>
      <p role="status" style={{ ...bodyText, margin: 0 }}>
        {t('host.failed', { name })}
      </p>
    </Panel>
  );
}

/** Only validated public viewer fields enter a module, never the state used by old React parts. */
export function StudioHostParts({
  sources,
  state,
  parts,
  page,
  children,
}: {
  sources?: HostPartSources;
  state: StudioState;
  parts?: HostParts;
  page: StudioPage;
  children: ReactNode;
}) {
  const parsed = viewerSchema.safeParse(state.viewer);
  const identity = parsed.success ? JSON.stringify(parsed.data) : undefined;
  const viewer = useMemo(
    () => (identity ? viewerSchema.parse(JSON.parse(identity)) : undefined),
    [identity],
  );
  const checked = hostPartSourcesSchema.safeParse(sources);
  const descriptors = checked.success ? JSON.stringify(checked.data) : undefined;
  const combined = useMemo(() => {
    if (!viewer || !descriptors) return parts;
    const result: HostParts = { ...parts };
    const entries = Object.entries(JSON.parse(descriptors) as HostPartSources);
    for (const [place, source] of entries) {
      const id = place as keyof HostPartSources;
      result[id] = [
        ...(parts?.[id] ?? []),
        {
          id: `module:${id}`,
          draw: () => (
            <HostPartModule
              key={`${source}:${identity}`}
              source={source}
              viewer={viewer}
              place={id}
            />
          ),
        },
      ];
    }
    return result;
  }, [viewer, descriptors, parts, identity]);
  return (
    <StudioPlaces state={state} parts={combined} page={page}>
      {children}
    </StudioPlaces>
  );
}
