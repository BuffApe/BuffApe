// The product app first; saved review below it, and the existing scenes last.
import { useT } from '@buffcore/i18n/react';
import { type ReactNode, useMemo } from 'react';
import { IsolatedFrames } from '../../../components/frame-isolation.tsx';
import { Page } from '../../../components/Page.tsx';
import { Loading } from '../../../components/states.tsx';
import { captionText } from '../../../components/styles.ts';
import type { PrototypeComment } from '../../app/prototype.ts';
import type { OnePress } from '../../app/usePrototypeApproveAll.ts';
import { HostSide } from '../frame/HostSide.tsx';
import { Place } from '../frame/Place.tsx';
import type { Level } from '../types.ts';
import { Row } from '../work/parts.tsx';
import { hasRuleSigners } from './ApprovalSignatures.tsx';
import { DesignLevel } from './DesignLevel.tsx';
import { PrototypeApp, type PrototypeAppProps } from './PrototypeApp.tsx';
import { ApproveBlock, ApproveWhy, PrototypeReview } from './PrototypeReview.tsx';
import { PrototypeScenes } from './PrototypeScenes.tsx';
import { PrototypeSimplePage } from './PrototypeSimplePage.tsx';
import type { PrototypeSnapshotProps } from './PrototypeSnapshot.tsx';
import type { PrototypeChecks } from './PrototypeVersionBar.tsx';
import { prototypeAddress } from './prototype-bridge.ts';
import { PROTOTYPE_HOME_LAYOUT } from './prototype-home-layout.ts';
import { canApprove, PROTO_VIEWS, type ProtoView } from './protoView.ts';
import type { LoopMoment, LoopSample } from './types.ts';
import { PrototypeWorkspace, type WorkspaceSetup } from './workspace-state.tsx';

export type PrototypeSample = Pick<LoopSample, 'product' | 'proto' | 'journeys' | 'choices'>;
/** The comp (`PrototypeComp`): shown in the app's place while `open`, else its summary below. */
export interface CompSlot {
  open: boolean;
  view: ReactNode;
  summary?: ReactNode;
}
export interface PrototypePageProps {
  appUrl?: string;
  home?: PrototypeAppProps;
  simple?: { checks?: PrototypeChecks; one?: OnePress };
  title?: ReactNode;
  reviewPanel?: ReactNode;
  comp?: CompSlot;
  snapshot?: PrototypeSnapshotProps;
  onConsoleRetry?: () => void;
  sample: PrototypeSample;
  moment?: LoopMoment;
  view?: ProtoView;
  onApprove?: () => void;
  /** Reopen an AI approval (S4): a person's, at every level. */
  onReopen?: () => void;
  onCompare?: (a: string, b: string) => void;
  onPair?: (a: string, b: string) => void;
  onComment?: (comment: PrototypeComment) => void;
  onContext?: (screen: string, step: number) => void;
  onVersion?: (version: string) => void;
  onCommentMode?: () => void;
  onRecord?: () => void;
  onBuild?: (label: string) => void;
  onChange?: (label: string) => void;
  onDevice?: (device: NonNullable<ProtoView['device']>) => void;
  onOrientation?: (orientation: NonNullable<ProtoView['orientation']>) => void;
  onFocus?: (focus: ProtoView['focus']) => void;
  onJourney?: (id: string) => void;
  onPlayer?: (action: 'play' | 'next' | 'start') => void;
  onData?: (data: ProtoView['data']) => void;
  onMarks?: (on: boolean) => void;
  onCatchUp?: () => void;
  onAction?: (action: string) => void;
  level?: Level | null;
  /** What marking adds to the workspace: the overlay over the device, the marks' count, the tool. */
  workspace?: Pick<WorkspaceSetup, 'overlay' | 'changes' | 'tool' | 'onTool'>;
}

export function PrototypePage(props: PrototypePageProps) {
  const { sample, moment, view: suppliedView, onApprove } = props;
  const t = useT();
  const setup = useWorkspaceSetup(props);
  const source = suppliedView ?? (moment ? PROTO_VIEWS[moment] : undefined);
  const view = source && {
    ...source,
    journey: source.journey ?? sample.journeys.flatMap((role) => role.journeys)[0]?.id,
  };
  if (!view) return <Loading />;
  if (props.simple && props.home)
    return (
      <PrototypeSimplePage
        {...props}
        view={view}
        preview={
          <PrototypeWorkspace setup={setup}>
            <PrototypeApp
              {...props.home}
              preview={{
                roles: sample.journeys,
                device: view.device,
                onDevice: props.onDevice,
                orientation: view.orientation,
                onOrientation: props.onOrientation,
              }}
            />
          </PrototypeWorkspace>
        }
      />
    );
  const approve = canApprove(view);
  const legacyHref = !props.home ? prototypeAddress(props.appUrl)?.href : undefined;
  return (
    <HostSide subject={{ change: sample.proto.change.id, version: view.version }}>
      <Page
        boundedHeader={!!props.home}
        crumbs={[prototypeCrumb(sample, view, t)].filter(Boolean)}
        title={props.title ?? t('studio.frame.page.prototype')}
        sub={t(props.home ? 'studio.prototype.intro' : 'studio.loop.proto.lead', {
          name: sample.product.name,
        })}
        actions={
          !props.home && (approve || legacyHref) ? (
            <Row>
              {legacyHref && (
                <a
                  href={legacyHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: 'var(--brand-ink)' }}
                >
                  {t('studio.loop.proto.open')}
                </a>
              )}
              {approve && <ApproveBlock view={view} onApprove={onApprove} />}
            </Row>
          ) : undefined
        }
      >
        {props.home && <style>{PROTOTYPE_HOME_LAYOUT}</style>}
        {props.home ? (
          <IsolatedFrames reason={t('studio.prototype.status.blocked')}>
            <span data-prototype-draft title={t('studio.prototype.draft')} style={captionText}>
              {t('studio.prototype.draft')}
            </span>
            {props.comp?.open && props.comp.view}
            <div
              hidden={props.comp?.open || undefined}
              style={{ display: props.comp?.open ? 'none' : 'contents' }}
            >
              <PrototypeApp {...props.home} />
            </div>
            {!props.comp?.open && props.comp?.summary}
            {/* A sibling, not the app's slot: a flip between the app's states (starting, running)
              swaps the app's tree and must not remount the review beside it. */}
            <PrototypeReview
              {...props}
              view={view}
              snapshotOk={
                (props.home.snapshotReady ?? props.home.running) && props.home.source !== 'missing'
              }
            />
            <PrototypeScenes {...props} view={view} />
          </IsolatedFrames>
        ) : (
          <>
            <DesignLevel
              level={props.level === null ? undefined : (props.level ?? 'guide')}
              needsRight={!!view.needsRight}
              named={hasRuleSigners(view.signatures)}
            />
            <ApproveWhy view={view} />
            <PrototypeReview {...props} view={view} />
          </>
        )}
        <Place id="approve:prototype" />
      </Page>
    </HostSide>
  );
}

/** What the page gives the workspace, kept while none of it changes (the stage reads it). */
function useWorkspaceSetup({ sample, home, workspace }: PrototypePageProps): WorkspaceSetup {
  const { consoleUrl, others, consoleOthers } = sample.proto;
  const { overlay, changes, tool, onTool } = workspace ?? {};
  const appUrl = home?.url;
  return useMemo(
    () => ({
      overlay,
      changes,
      tool,
      onTool,
      appUrl,
      consoleUrl,
      screens: { app: others, console: consoleOthers ?? [] },
    }),
    [overlay, changes, tool, onTool, appUrl, consoleUrl, others, consoleOthers],
  );
}

function prototypeCrumb(sample: PrototypeSample, view: ProtoView, t: ReturnType<typeof useT>) {
  const { proto } = sample;
  const picked = proto.lanes.find((lane) => lane.id === view.lane);
  if (!view.lane) return [proto.change.id, proto.change.name].filter(Boolean).join(' \u00b7 ');
  return picked ? `${picked.id} \u00b7 ${picked.name}` : t('studio.loop.proto.mainEyebrow');
}
