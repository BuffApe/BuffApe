// Who uses it: a table (role, where, what we know) where there is room, a short card per role on a
// phone. A column the brief says nothing about is left out.
import { useT } from '@buffcore/i18n/react';
import type { CSSProperties } from 'react';
import { captionText } from '../../../components/styles.ts';
import { useNarrow } from '../../../use-narrow.ts';
import { NARROW_BELOW } from '../frame/layout.ts';
import { briefMuted, briefText, hairline, plainList } from './BriefSection.tsx';
import type { BriefDoc } from './types.ts';

type Who = BriefDoc['who'];

/** A long word (a link, a made-up name) wraps instead of pushing the page sideways. */
const wraps: CSSProperties = { overflowWrap: 'anywhere', minWidth: 0 };
const strong: CSSProperties = {
  ...briefText,
  ...wraps,
  color: 'var(--text-strong)',
  fontWeight: 'var(--weight-semibold)',
};

function WhoCards({ who }: { who: Who }) {
  const t = useT();
  return (
    <ul style={{ ...plainList, gap: 0 }}>
      {who.map((w, i) => (
        <li
          // biome-ignore lint/suspicious/noArrayIndexKey: the brief's own rows, in order; two may match
          key={i}
          style={{
            display: 'grid',
            gap: 'var(--space-1)',
            paddingBlock: 'var(--space-3)',
            ...(i ? { borderBlockStart: hairline } : {}),
          }}
        >
          <span
            style={{
              display: 'flex',
              alignItems: 'baseline',
              gap: 'var(--space-2)',
              flexWrap: 'wrap',
            }}
          >
            <strong style={strong}>{w.role}</strong>
            {w.where && <span style={captionText}>{t(`studio.loop.where.${w.where}`)}</span>}
          </span>
          {w.note && <span style={{ ...briefMuted, ...wraps }}>{w.note}</span>}
        </li>
      ))}
    </ul>
  );
}

export function BriefWho({ who }: { who: Who }) {
  const t = useT();
  const phone = useNarrow(NARROW_BELOW);
  if (phone) return <WhoCards who={who} />;
  const where = who.some((w) => w.where);
  const know = who.some((w) => w.note);
  const cell: CSSProperties = {
    ...briefText,
    ...wraps,
    textAlign: 'start',
    verticalAlign: 'top',
    padding: 'var(--space-3) var(--space-3) var(--space-3) 0',
    borderBlockEnd: hairline,
  };
  const head: CSSProperties = {
    ...cell,
    ...captionText,
    paddingBlock: 'var(--space-2)',
    fontWeight: 'var(--weight-medium)',
  };
  return (
    <table style={{ inlineSize: '100%', borderCollapse: 'collapse' }}>
      <thead>
        <tr>
          <th style={head}>{t('studio.loop.brief.who.role')}</th>
          {where && <th style={head}>{t('studio.loop.brief.who.where')}</th>}
          {know && <th style={head}>{t('studio.loop.brief.who.know')}</th>}
        </tr>
      </thead>
      <tbody>
        {who.map((w, i) => {
          const c = i === who.length - 1 ? { ...cell, borderBlockEnd: 0 } : cell;
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: the brief's own rows, in order; two may match
            <tr key={i}>
              <th scope="row" style={{ ...c, ...strong }}>
                {w.role}
              </th>
              {where && (
                <td style={{ ...c, whiteSpace: 'nowrap' }}>
                  {w.where ? t(`studio.loop.where.${w.where}`) : ''}
                </td>
              )}
              {know && <td style={{ ...c, color: 'var(--text-muted)' }}>{w.note ?? ''}</td>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
