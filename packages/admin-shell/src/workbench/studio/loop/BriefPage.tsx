import { useT } from '@buffcore/i18n/react';
import { type ReactNode, useState } from 'react';
import { Page } from '../../../components/Page.tsx';
import type { FirstRead } from '../../app/first-read.ts';
import { Place } from '../frame/Place.tsx';
import { BriefDocument } from './BriefDocument.tsx';
import { type BriefRead, BriefReading } from './BriefReading.tsx';
import { FirstReadPanel } from './FirstReadPanel.tsx';
import { DocHeading, SavedMark, StepSlot } from './one/StepParts.tsx';
import type { StepDraft } from './SaveStep.tsx';
import type { BriefDoc, BriefShort, LoopSample } from './types.ts';

export interface BriefSample {
  product: { name: string; agent: { name: string } };
  brief: BriefDoc;
  notThis?: readonly string[];
  choices?: Partial<LoopSample['choices']>;
}

interface BriefPageProps {
  sample: BriefSample;
  saved?: boolean;
  onNext?: (label: string) => void;
  /** Ask about a part of the brief from its reading sheet (the chat's composer). */
  onAnswer?: (question: string) => void;
  /** (BC-D41): the step's save, why its next waits, its turn still writing. */
  draft?: StepDraft;
  /**
   * The step's "Your turn" card, the only place the step asks the person anything; drawn without
   * one, the page shows only the step's own.
   */
  card?: ReactNode;
  /** "Not this project": the lines in plan/not-this.md, to read; unset draws no card. */
  notThis?: readonly string[];
  /** A section open to read at the start (a scene or a test). */
  reading?: BriefShort | 'whole';
  /** The agent's first read of the files brought, while the brief is written from them. */
  firstRead?: FirstRead;
}

/** What a section is called on the page, for its reading sheet's title. */
const NAMES: Record<BriefShort, string> = {
  what: 'studio.loop.brief.what',
  who: 'studio.loop.brief.who',
  kind: 'studio.loop.brief.kind',
  earns: 'studio.loop.brief.earns',
  must: 'studio.loop.brief.must',
  later: 'studio.loop.brief.later',
};

export function BriefPage({
  sample,
  saved = true,
  onNext,
  onAnswer,
  draft,
  card,
  notThis,
  reading,
  firstRead,
}: BriefPageProps) {
  const t = useT();
  const { brief } = sample;
  const agent = sample.product.agent.name;
  const title = t('studio.loop.brief.title', { name: sample.product.name });
  const [read, setRead] = useState<BriefRead | undefined>(() => {
    if (reading === 'whole') return { title, whole: true };
    const part = reading && brief.read?.[reading];
    return reading && part ? { title: t(NAMES[reading]), part } : undefined;
  });
  return (
    <Page
      crumbs={[t('studio.frame.rail.step', { n: 1 }), t('studio.frame.page.brief')]}
      title={title}
      actions={<SavedMark saved={saved && (!draft?.save || draft.save.state === 'saved')} />}
    >
      <Place id="tabs:brief" />
      <StepSlot card={card} shown step="brief" agent={agent} draft={draft} onNext={onNext} />
      <DocHeading step="brief" />
      {/* The brief's Open questions are its own text here; the card above asks them. */}
      <div style={{ minWidth: 0, display: 'grid', gap: 'var(--space-4)' }}>
        {firstRead && <FirstReadPanel read={firstRead} agent={agent} />}
        <BriefDocument
          brief={brief}
          title={title}
          onRead={setRead}
          notThis={notThis && { lines: notThis, name: sample.product.name }}
        />
        <Place id="side:brief" />
      </div>
      {read && (
        <BriefReading
          read={read}
          parts={brief.whole ?? []}
          onAsk={onAnswer}
          onClose={() => setRead(undefined)}
        />
      )}
    </Page>
  );
}
