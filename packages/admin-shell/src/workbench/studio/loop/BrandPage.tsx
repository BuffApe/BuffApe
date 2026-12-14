// Step 3, the brand: three directions, each shown by the real app in its own theme; one picked and
// refined by talking, with approval language that follows the effective development level.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Banner } from '../../../components/Banner.tsx';
import { Disclosure } from '../../../components/Disclosure.tsx';
import { Page } from '../../../components/Page.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { Place } from '../frame/Place.tsx';
import { AppScene } from '../frame/RealApp.tsx';
import type { Level } from '../types.ts';
import type { AppIconCardProps } from './AppIconCard.tsx';
import { hasRuleSigners, type RuleSignatures } from './ApprovalSignatures.tsx';
import { BrandActions } from './BrandActions.tsx';
import { type BrandApproval, BrandApprovalCard } from './BrandApproval.tsx';
import { ColorPanel, ShapeAndVoice, Three } from './BrandDirections.tsx';
import { ControlReason } from './ControlReason.tsx';
import { DesignLevel } from './DesignLevel.tsx';
import { ChoiceCard, Peek, TwoColumns } from './parts.tsx';
import { type StepDraft, StepNotes, WritingNote } from './SaveStep.tsx';
import type { Direction, LoopSample } from './types.ts';
import type { DesignResult } from './useDesignApproval.ts';

export type BrandSample = Pick<LoopSample, 'directions' | 'brandPick'> & {
  product: { agent: { name: string } };
  proto: { scenes: { app: string } };
  icon?: Pick<AppIconCardProps, 'name' | 'color'>;
};

type PickedProps = Pick<
  BrandPageProps,
  'sample' | 'level' | 'approval' | 'approvedBy' | 'onPick'
> & {
  d: Direction;
};

function Picked({ sample, d, level, approval, approvedBy, onPick }: PickedProps) {
  const t = useT();
  const effective = level;
  return (
    <>
      {effective === 'auto' && sample.brandPick.id === d.id && (
        <BrandChoice
          sample={sample}
          d={d}
          onPick={onPick}
          locked={!!(approval || approvedBy)}
          chosenAgent={approval?.agent}
        />
      )}
      <TwoColumns
        main={
          <Panel>
            <Peek height="38rem">
              <AppScene
                scene={sample.proto.scenes.app}
                title={d.name}
                theme={d.theme}
                preview={d.preview}
                empty={t('studio.loop.brand.emptyScreens', { page: t('studio.frame.page.dev') })}
              />
            </Peek>
          </Panel>
        }
        side={
          <>
            <ColorPanel d={d} />
            <ShapeAndVoice d={d} />
          </>
        }
      />
    </>
  );
}

function BrandChoice({
  sample,
  d,
  onPick,
  locked,
  chosenAgent,
}: Pick<PickedProps, 'sample' | 'd' | 'onPick'> & { locked: boolean; chosenAgent?: string }) {
  const t = useT();
  const agent = chosenAgent ?? sample.product.agent.name;
  const choose = !locked && onPick ? () => onPick() : undefined;
  return (
    <ControlReason
      disabled={!choose}
      why={locked ? t('studio.loop.design.why.approved') : undefined}
    >
      <ChoiceCard
        onAction={choose}
        agent={agent}
        def={{
          question: t('studio.loop.brand.which'),
          options: sample.directions.map((x) => ({ id: x.id, label: x.name })),
          pick: d.id,
          why: sample.brandPick.why,
        }}
        made={{ id: d.id, by: 'agent' }}
      />
    </ControlReason>
  );
}

export interface BrandPageProps {
  sample: BrandSample;
  level: Level | null;
  /** The direction the person picked, and refined; none shows the three. */
  picked?: string;
  /** With the three showing: the look the product already uses, marked on its card. */
  inUse?: string;
  onPick?: (id?: string) => void;
  onChoose?: (label: string) => void;
  onApprove?: (direction: string) => void;
  approvedBy?: string;
  sub?: string;
  approvalPending?: boolean;
  approvalWhy?: string;
  needsRight?: 'approve';
  signatures?: RuleSignatures;
  approval?: BrandApproval;
  onChangeChoice?: () => void;
  approvalResult?: DesignResult;
  onJourneys?: (label: string) => void;
  draft?: StepDraft;
  /** The looks of the product's own: their heading, what shows above them, and whether they show yet. */
  looks?: { title: string; sub: ReactNode; above?: ReactNode; hidden?: boolean };
}

export function BrandPage(props: BrandPageProps) {
  const { sample, level, picked, onPick, approvedBy } = props;
  const t = useT();
  const d = sample.directions.find((x) => x.id === picked);
  const title =
    d?.name ??
    props.looks?.title ??
    t(sample.directions.length === 3 ? 'studio.loop.brand.three' : 'studio.frame.page.brand');
  return (
    <Page
      crumbs={[t('studio.frame.rail.step', { n: 3 }), t('studio.frame.page.brand')]}
      title={title}
      sub={
        d
          ? (props.sub ?? t('studio.loop.brand.refined'))
          : (props.looks?.sub ?? t('studio.loop.brand.lead'))
      }
      actions={<BrandActions {...props} d={d} />}
    >
      <Place id="tabs:brand" />
      {props.draft?.writing && <WritingNote agent={sample.product.agent.name} />}
      {props.draft?.error && <Banner tone="error">{props.draft.error}</Banner>}
      {/* Who approves and the files Approve saves: there for anyone who looks, closed by default. */}
      <Disclosure summary={t('studio.frame.details')}>
        <DesignLevel
          level={level ?? undefined}
          needsRight={!!props.needsRight}
          named={hasRuleSigners(props.signatures)}
        />
        {props.draft && (
          <StepNotes
            draft={{ ...props.draft, writing: false, error: undefined }}
            agent={sample.product.agent.name}
          />
        )}
      </Disclosure>
      {props.approval && (
        <BrandApprovalCard approval={props.approval} onChange={props.onChangeChoice} />
      )}
      {approvedBy && !props.approval && (
        <Banner tone="success" icon="shield-check">
          {approvedBy}
        </Banner>
      )}
      {d ? (
        <Picked
          sample={sample}
          d={d}
          level={level}
          approval={props.approval}
          approvedBy={approvedBy}
          onPick={onPick}
        />
      ) : (
        <>
          {props.looks?.above}
          {!props.looks?.hidden && <Three sample={sample} onPick={onPick} inUse={props.inUse} />}
        </>
      )}
      <Place id="approve:brand" />
    </Page>
  );
}
