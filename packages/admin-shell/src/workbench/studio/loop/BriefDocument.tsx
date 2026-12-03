// The brief, short first: What it is, Who uses it, Kind, How it earns, Must have and Not now, each
// a sentence or a few items with Read more; the rest of the brief one Read the whole brief away.
// A section the brief does not have is left out, never a placeholder.
import { useLocale, useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { Chip } from '../../../components/Chip.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { captionText } from '../../../components/styles.ts';
import { BriefLists } from './BriefLists.tsx';
import type { BriefRead } from './BriefReading.tsx';
import { BriefSection, briefMuted, briefText, hairline } from './BriefSection.tsx';
import { BriefWho } from './BriefWho.tsx';
import { NotThisCard, type NotThisCardProps } from './NotThisCard.tsx';
import { Seal } from './parts.tsx';
import type { BriefDoc, BriefShort } from './types.ts';

/** The rest of the brief: the sections the page does not show, named, and the button to read all. */
function WholeBrief({ brief, onRead }: { brief: BriefDoc; onRead: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  const shown = new Set(Object.values(brief.read ?? {}).map((part) => part.heading));
  const others = (brief.whole ?? []).filter((part) => !shown.has(part.heading));
  return (
    <section
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 'var(--space-3)',
        paddingBlock: 'var(--space-5)',
        borderBlockStart: hairline,
      }}
    >
      {others.length > 0 && (
        <span style={{ ...captionText, flex: '1 1 16rem', minWidth: 0 }}>
          {t('studio.loop.brief.alsoIn', {
            sections: new Intl.ListFormat(locale, { type: 'conjunction' }).format(
              others.map((part) => part.heading),
            ),
          })}
        </span>
      )}
      <Button variant="secondary" icon="book-open" onClick={onRead}>
        {t('studio.loop.brief.readAll')}
      </Button>
    </section>
  );
}

export function BriefDocument({
  brief,
  title,
  onRead,
  notThis,
}: {
  brief: BriefDoc;
  /** The whole brief's title in the reading sheet. */
  title: string;
  onRead?: (read: BriefRead) => void;
  /** "Not this project"; unset draws none. */
  notThis?: Omit<NotThisCardProps, 'first'>;
}) {
  const t = useT();
  const kindLine =
    brief.kindLine ?? (brief.kind ? t(`studio.loop.brief.kind.${brief.kind}`) : undefined);
  const has: Record<BriefShort, boolean> = {
    what: Boolean(brief.what),
    who: brief.who.length > 0,
    kind: Boolean(brief.kind || kindLine),
    earns: Boolean(brief.earns),
    must: Boolean(brief.must?.length),
    later: Boolean(brief.later?.length),
  };
  const first = (['what', 'who', 'kind', 'earns'] as const).find((key) => has[key]);
  const listsFirst = !first && (has.must || has.later);
  const whole = Boolean(onRead && brief.whole?.length);
  const open = (key: BriefShort, name: string) => {
    const part = brief.read?.[key];
    return onRead && part ? () => onRead({ title: name, part }) : undefined;
  };
  const section = (key: BriefShort, name: string) => ({
    first: first === key,
    title: name,
    onMore: open(key, name),
  });
  if (!first && !listsFirst && !whole && !notThis) return null;
  return (
    <Panel>
      <div style={{ display: 'grid', minWidth: 0 }}>
        {has.what && (
          <BriefSection {...section('what', t('studio.loop.brief.what'))}>
            <p style={briefText}>{brief.what}</p>
          </BriefSection>
        )}
        {has.who && (
          <BriefSection {...section('who', t('studio.loop.brief.who'))}>
            <BriefWho who={brief.who} />
          </BriefSection>
        )}
        {has.kind && (
          <BriefSection
            {...section('kind', t('studio.loop.brief.kind'))}
            badge={brief.kind && <Chip size="sm">{brief.kind}</Chip>}
          >
            {kindLine && <p style={briefMuted}>{kindLine}</p>}
          </BriefSection>
        )}
        {has.earns && (
          <BriefSection
            {...section('earns', t('studio.loop.brief.earns'))}
            badge={<Seal>{t('studio.loop.money')}</Seal>}
          >
            <p style={briefText}>{brief.earns}</p>
          </BriefSection>
        )}
        <BriefLists
          brief={brief}
          first={listsFirst}
          onRead={onRead && ((key, name) => open(key, name)?.())}
        />
        {whole && onRead && (
          <WholeBrief brief={brief} onRead={() => onRead({ title, whole: true })} />
        )}
        {notThis && <NotThisCard {...notThis} first={!first && !listsFirst && !whole} />}
      </div>
    </Panel>
  );
}
