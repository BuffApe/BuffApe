// The Brief's "Not this project": the lines the owner never wants, in their words, to read. A change
// goes through the step's card ("Change something"), so the agent edits plan/not-this.md.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { BriefSection, briefMuted, briefText, hairline, plainList } from './BriefSection.tsx';

export interface NotThisCardProps {
  lines: readonly string[];
  /** The product's name, for the lead. */
  name: string;
  first?: boolean;
}

export function NotThisCard({ lines, name, first }: NotThisCardProps) {
  const t = useT();
  return (
    <BriefSection
      first={first}
      title={t('studio.start.not.title')}
      badge={lines.length ? <Badge>{String(lines.length)}</Badge> : undefined}
    >
      <p style={briefMuted}>{t('studio.start.not.lead', { name })}</p>
      {lines.length ? (
        <ul style={{ ...plainList, gap: 0 }}>
          {lines.map((line, i) => (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: the owner's own lines, in file order; two may match
              key={i}
              translate="no"
              style={{
                ...briefText,
                paddingBlock: 'var(--space-1)',
                overflowWrap: 'anywhere',
                ...(i ? { borderBlockStart: hairline } : {}),
              }}
            >
              {line}
            </li>
          ))}
        </ul>
      ) : (
        <p style={briefText}>{t('studio.start.not.empty')}</p>
      )}
    </BriefSection>
  );
}
