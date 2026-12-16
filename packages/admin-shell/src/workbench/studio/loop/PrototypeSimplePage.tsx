import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { visuallyHidden } from '../../../components/field.tsx';
import { IsolatedFrames } from '../../../components/frame-isolation.tsx';
import { HostSide } from '../frame/HostSide.tsx';
import { usePrototypeNarrow } from '../frame/layout.ts';
import { Place } from '../frame/Place.tsx';
import { Compare } from './ProtoCompare.tsx';
import type { PrototypePageProps } from './PrototypePage.tsx';
import { PrototypeReview } from './PrototypeReview.tsx';
import { PrototypeScenes } from './PrototypeScenes.tsx';
import { PrototypeVersionBar } from './PrototypeVersionBar.tsx';
import {
  PrototypeFocus,
  prototypeHeadingId,
  prototypePanelId,
  usePrototypeFocus,
  usePrototypePanel,
} from './prototype-focus.ts';
import type { ProtoView } from './protoView.ts';
import { snapshotProblemsId } from './SnapshotProblems.tsx';

/** The app fills the first screen. The existing machine controls follow it in the same scroll. */
export function PrototypeSimplePage(
  props: PrototypePageProps & { view: ProtoView; preview: ReactNode },
) {
  const t = useT();
  const { view, sample, preview, home, onCompare, onPair } = props;
  const focus = usePrototypeFocus(usePrototypeNarrow());
  const comp = props.comp?.open && !view.compare;
  const showProblems =
    home && !view.reviewOnly && props.snapshot?.reply?.status === 'failed'
      ? () => {
          const problems = focus.root.current?.querySelector<HTMLElement>(`#${snapshotProblemsId}`);
          problems?.focus({ preventScroll: true });
          problems?.scrollIntoView({ block: 'start' });
        }
      : undefined;
  return (
    <IsolatedFrames reason={t('studio.prototype.status.blocked')}>
      <PrototypeFocus value={focus}>
        <div ref={focus.root} style={{ display: 'contents' }}>
          <HostSide subject={{ change: sample.proto.change.id, version: view.version }}>
            <section
              data-prototype-simple
              style={{
                display: 'grid',
                // The comp is a page of its own length; the app fills the first screen.
                gridTemplateRows: comp
                  ? 'auto auto'
                  : 'auto minmax(calc(var(--width-margin) * .6), 1fr)',
                blockSize: comp ? undefined : '100%',
                minBlockSize: 'calc(var(--width-margin) + var(--control-lg))',
              }}
            >
              <h1 id={prototypeHeadingId} tabIndex={-1} style={visuallyHidden}>
                {props.title ?? t('studio.frame.page.prototype')}
              </h1>
              <PrototypeVersionBar
                {...props}
                checks={props.simple?.checks}
                one={props.simple?.one}
                onProblems={showProblems}
              />
              {comp && props.comp?.view}
              <div
                hidden={view.compare || props.comp?.open || undefined}
                style={{
                  display: view.compare || props.comp?.open ? 'none' : 'grid',
                  minBlockSize: 0,
                }}
              >
                {preview}
              </div>
              {view.compare && <PrototypeComparison {...{ sample, view, onCompare, onPair }} />}
            </section>
          </HostSide>
          {home && (
            <div
              style={{
                display: 'grid',
                padding: 'var(--space-4)',
                gap: 'var(--space-3)',
                minInlineSize: 0,
              }}
            >
              {!props.comp?.open && props.comp?.summary}
              <PrototypeReview
                {...props}
                snapshotOk={(home.snapshotReady ?? home.running) && home.source !== 'missing'}
              />
              <PrototypeScenes {...props} />
              <Place id="approve:prototype" />
            </div>
          )}
        </div>
      </PrototypeFocus>
    </IsolatedFrames>
  );
}

function PrototypeComparison({
  sample,
  view,
  onCompare,
  onPair,
}: Pick<PrototypePageProps, 'sample' | 'onCompare' | 'onPair'> & { view: ProtoView }) {
  const dismiss = usePrototypePanel('compare', () => onCompare?.(view.version, view.version));
  return (
    <div
      id={prototypePanelId('compare')}
      tabIndex={-1}
      style={{ overflow: 'auto', padding: 'var(--space-4)' }}
    >
      <Compare
        proto={sample.proto}
        live={view.live}
        pair={view.pair}
        version={view.version}
        approvedVersion={view.approvedVersion}
        onPair={onPair}
        onClose={onCompare && dismiss}
      />
    </div>
  );
}
