// Draft P4's plans block: up to three plans side by side, the popular one marked, and an optional
// comparison table under them (one block, so a pricing page is hero, plans, FAQ, band). Prices
// are numbers the owner sets, formatted in the reader's language; no monthly-yearly switch, since
// pages run without JavaScript.
import { Icon } from '../../../packages/admin-shell/src/components/Icon.tsx';
import {
  Data,
  hairline,
  LinkButton,
  labelText,
  mutedText,
  smallText,
  strongText,
  titleText,
} from './content-p2-ui.tsx';
import type { Section } from './content-p4-data.ts';
import { Band, cardTitle, SectionHead } from './content-p4-ui.tsx';
import { useP4T, usePageLanguage } from './content-p4-words.ts';

type Plans = Extract<Section, { type: 'plans' }>;

function Cell({ value }: { value: boolean | string }) {
  const t = useP4T();
  if (typeof value === 'string') return <Data>{value}</Data>;
  return (
    <span
      role="img"
      aria-label={t(value ? 'p4.compare.yes' : 'p4.compare.no')}
      style={{ display: 'inline-flex', color: value ? 'var(--success-ink)' : 'var(--text-muted)' }}
    >
      <Icon name={value ? 'check' : 'x'} size="var(--icon-sm)" />
    </span>
  );
}

function Compare({ block, phone }: { block: Plans; phone?: boolean }) {
  const t = useP4T();
  const cell = {
    paddingBlock: 'var(--space-3)',
    paddingInline: phone ? 'var(--space-2)' : 'var(--space-4)',
    borderBlockEnd: hairline,
    textAlign: 'center',
  } as const;
  return (
    <div style={{ display: 'grid', gap: 'var(--space-4)', marginBlockStart: 'var(--space-8)' }}>
      <SectionHead title={t('p4.compare.title')} />
      <div style={{ overflowX: 'auto' }}>
        <table
          style={{
            inlineSize: '100%',
            borderCollapse: 'collapse',
            ...(phone ? smallText : { ...smallText, fontSize: 'var(--font-size-body)' }),
          }}
        >
          <thead>
            <tr>
              <th style={{ ...cell, ...labelText, textAlign: 'start', paddingInlineStart: 0 }}>
                {t('p4.compare.feature')}
              </th>
              {block.plans.map((p) => (
                <th key={p.name} style={{ ...cell, ...strongText }}>
                  <Data>{p.name}</Data>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.compare?.map((row) => (
              <tr key={row.label}>
                <th
                  scope="row"
                  style={{
                    ...cell,
                    textAlign: 'start',
                    paddingInlineStart: 0,
                    fontWeight: 'var(--weight-regular)',
                    color: 'var(--text-body)',
                  }}
                >
                  <Data>{row.label}</Data>
                </th>
                {row.cells
                  .map((c, i) => [block.plans[i]?.name ?? '', c] as const)
                  .map(([plan, c]) => (
                    <td key={plan} style={{ ...cell, color: 'var(--text-strong)' }}>
                      <Cell value={c} />
                    </td>
                  ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function PlansBlock({ block, phone }: { block: Plans; phone?: boolean }) {
  const t = useP4T();
  const language = usePageLanguage();
  const money = new Intl.NumberFormat(language, {
    style: 'currency',
    currency: block.currency,
    maximumFractionDigits: 0,
  });
  return (
    <Band phone={phone}>
      <ul
        aria-label={t('p4.plans.label')}
        style={{
          display: 'grid',
          gridTemplateColumns: phone ? '1fr' : `repeat(${block.plans.length}, minmax(0, 1fr))`,
          gap: 'var(--space-4)',
          margin: 0,
          padding: 0,
          listStyle: 'none',
          alignItems: 'stretch',
        }}
      >
        {block.plans.map((p) => (
          <li
            key={p.name}
            style={{
              display: 'grid',
              gridTemplateRows: 'auto auto auto 1fr auto',
              gap: 'var(--space-4)',
              padding: 'var(--space-6)',
              border: p.popular
                ? 'var(--border-width-selected) solid var(--brand-solid)'
                : hairline,
              borderRadius: 'var(--radius-lg)',
              background: 'var(--surface-panel)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
              <h3 style={cardTitle}>
                <Data>{p.name}</Data>
              </h3>
              {p.popular && (
                <span
                  style={{
                    ...labelText,
                    paddingInline: 'var(--space-2)',
                    borderRadius: 'var(--radius-pill)',
                    background: 'var(--brand-tint)',
                    color: 'var(--brand-ink)',
                  }}
                >
                  {t('p4.plans.popular')}
                </span>
              )}
            </div>
            <p
              style={{
                display: 'flex',
                alignItems: 'baseline',
                flexWrap: 'wrap',
                gap: 'var(--space-2)',
                margin: 0,
              }}
            >
              <span style={{ ...titleText }}>{money.format(p.price)}</span>
              {p.per && <span style={mutedText}>{t('p4.plans.per', { per: p.per })}</span>}
            </p>
            <p style={mutedText}>
              <Data>{p.text}</Data>
            </p>
            <ul
              style={{
                display: 'grid',
                gap: 'var(--space-2)',
                margin: 0,
                padding: 0,
                listStyle: 'none',
              }}
            >
              {p.points.map((point) => (
                <li
                  key={point}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--space-2)',
                    ...smallText,
                  }}
                >
                  <span style={{ display: 'inline-flex', color: 'var(--success-ink)' }}>
                    <Icon name="check" size="var(--icon-sm)" />
                  </span>
                  <Data>{point}</Data>
                </li>
              ))}
            </ul>
            <LinkButton
              look={p.popular ? 'primary' : 'secondary'}
              phone={phone}
              style={{ minBlockSize: 'var(--control-lg)' }}
            >
              <Data>{p.action.label}</Data>
            </LinkButton>
          </li>
        ))}
      </ul>
      {block.compare && <Compare block={block} phone={phone} />}
    </Band>
  );
}
