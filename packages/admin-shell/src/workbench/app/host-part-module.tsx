// One trusted host module at one place: it loads, mounts with the validated viewer (and the place's
// subject as plain JSON, when the place has one), and its failures stay inside that place.
import type { Viewer } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { useEffect, useRef, useState } from 'react';
import { Panel } from '../../components/Panel.tsx';
import { Loading } from '../../components/states.tsx';
import { bodyText } from '../../components/styles.ts';
import { loadHostPart } from './host-part-loader.ts';

/**
 * `subject` is the JSON text of the place's subject: the same text keeps the mount through polls, a
 * different text cleans it up and mounts again. Without one, the module gets exactly two arguments.
 */
export function HostPartModule({
  source,
  viewer,
  subject,
  name,
  named = false,
}: {
  source: string;
  viewer: Viewer;
  subject?: string;
  /** What the failure note calls this place: a catalog key, or the host's own words when `named`. */
  name: string;
  named?: boolean;
}) {
  const t = useT();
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
        cleanup =
          subject === undefined
            ? module.mount(target, viewer)
            : module.mount(target, viewer, JSON.parse(subject));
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
  }, [source, viewer, subject]);
  return (
    <>
      {status === 'loading' && <Loading />}
      {status === 'failed' && <HostPartFailed name={named ? name : t(name)} />}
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
