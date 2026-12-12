// Plans (P4's pricing): up to four plans side by side, the popular one marked, and an optional
// comparison under them, so a pricing page is hero, plans, FAQ, band. Prices are numbers the owner
// sets, formatted in the reader's language and the plan's currency. No monthly or yearly switch:
// pages run without JavaScript (the owner's decision, 2026-12-10).
import { type BlockContext, type Html, html } from '@buffcore/publish';
import { z } from 'zod';
import { icon } from './icons.ts';
import { box, button, head, line, link, siteBlock, text } from './parts.ts';

const plan = z
  .object({
    name: line(60),
    price: z.number().min(0).max(1_000_000_000),
    per: z.enum(['person', 'month']).optional(),
    text: text(200),
    points: z.array(line(120)).max(12).default([]),
    actionLabel: line(60),
    actionLink: link,
    popular: z.boolean().default(false),
  })
  .strict();

const row = z
  .object({
    label: line(100),
    cells: z.array(z.union([z.boolean(), z.string().trim().max(60)])).max(4),
  })
  .strict();

const currency = z
  .string()
  .regex(/^[A-Z]{3}$/, 'a currency code, such as USD or EUR')
  .default('USD');

type Plans = z.output<typeof plan>[];
type Row = z.output<typeof row>;

function cell(value: boolean | string | undefined, t: BlockContext['t']): Html {
  if (typeof value === 'string') return html`<span translate="no">${value}</span>`;
  if (value === undefined) return html``;
  const word = t(value ? 'site.compare.yes' : 'site.compare.no');
  return html`<span class="st-mark st-${value ? 'yes' : 'no'}" role="img" aria-label="${word}">${icon(value ? 'check' : 'x', 'sm')}</span>`;
}

function compare(plans: Plans, rows: Row[], t: BlockContext['t']): Html {
  if (!rows.length) return html``;
  const names = plans.map((p) => html`<th scope="col" translate="no">${p.name}</th>`);
  const body = rows.map(
    (r) =>
      html`<tr><th scope="row" translate="no">${r.label}</th>${plans.map((_, i) => html`<td>${cell(r.cells[i], t)}</td>`)}</tr>`,
  );
  return html`<div class="st-compare">${head(t('site.compare.title'))}<div class="st-table"><table><thead><tr><th scope="col">${t('site.compare.feature')}</th>${names}</tr></thead><tbody>${body}</tbody></table></div></div>`;
}

export const plans = siteBlock({
  name: 'plans',
  settings: z
    .object({
      currency,
      plans: z.array(plan).min(1).max(4),
      compare: z.array(row).max(30).default([]),
    })
    .strict(),
  render: (s, { locale, t }) => {
    // Cents when the owner gives them ($9.99), none on a whole price ($8).
    const money = (price: number) =>
      new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: s.currency,
        minimumFractionDigits: Number.isInteger(price) ? 0 : 2,
        maximumFractionDigits: 2,
      }).format(price);
    const cards = s.plans.map(
      (p) =>
        html`<li class="st-plan${p.popular ? ' st-popular' : ''}"><div class="st-plan-name"><h3 translate="no">${p.name}</h3>${p.popular ? html`<span class="st-badge">${t('site.plans.popular')}</span>` : ''}</div><p class="st-price"><strong>${money(p.price)}</strong>${p.per ? html`<span>${t('site.plans.per', { per: p.per })}</span>` : ''}</p>${p.text ? html`<p class="st-plan-text" translate="no">${p.text}</p>` : html`<span></span>`}<ul class="st-points" role="list">${p.points.map((point) => html`<li>${icon('check', 'sm')}<span translate="no">${point}</span></li>`)}</ul>${button(p.actionLabel, p.actionLink, p.popular ? 'primary' : 'secondary')}</li>`,
    );
    return box(
      'plans',
      html`<ul class="st-plan-list" style="--st-plans:${String(s.plans.length)}" aria-label="${t('site.plans.label')}">${cards}</ul>${compare(s.plans, s.compare, t)}`,
    );
  },
});
