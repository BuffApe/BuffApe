// The rest of the site sheet: a page of sections in publish's page layout (see `styles.ts`), the
// plans and their comparison, and a campaign page's top bar (`src/frame/`): the menu hidden and the
// one call to action in its place, on a wide screen only, as P4 draws it.

const PHONE = 599;

/**
 * Plain blocks (a heading, paragraphs) in a part of the page that also holds sections: their own
 * band in the reading column, a space-4 gap between them and a section's spacing (space-16) from
 * the sections around them, which add their own: about 128px, as P4's "Our story".
 */
const PROSE = '.pp-page:has(.st)>.pp-section:has(.st)';

/** A page that starts with a hero: the hero is its title. */
const HERO_FIRST = '.pp-page:has(>section:first-of-type>.st-hero:first-child)';

export const PAGE_CSS = `
.pp-page:has(.st){display:block;max-inline-size:none;padding:0}
.pp-page:has(.st)>header{display:grid;gap:var(--space-3);max-inline-size:72rem;margin-inline:auto;padding:var(--space-12) var(--space-6) 0}
${HERO_FIRST}>header>:is(.pp-title,.pp-lead){display:none}
${HERO_FIRST}>header{padding-block-start:var(--space-6)}
${HERO_FIRST}>header:not(:has(.pp-note)){display:none}
.pp-page:has(.st)>.pp-section{display:block}
.pp-page:has(.st)>.pp-section:not(:has(.st)){display:grid;gap:var(--space-4);max-inline-size:48rem;margin-inline:auto;padding:var(--space-16) var(--space-6)}
.pp-page:has(.st)>.pp-section:not(:has(.st)) h2{margin:0;font-size:var(--font-size-heading-2);line-height:var(--line-height-heading-2);letter-spacing:var(--tracking-tight)}
.pp-page:has(.st)>.pp-section:has(.st)>:not(.st){box-sizing:content-box;max-inline-size:48rem;margin:0 auto;padding-inline:var(--space-6)}
${PROSE}>:not(.st)+:not(.st){margin-block-start:var(--space-4)}
${PROSE}>:is(:first-child,.st+*):not(.st){margin-block-start:var(--space-16)}
${PROSE}>:is(:last-child,:has(+.st)):not(.st){margin-block-end:var(--space-16)}
${PROSE}>h2:not(.st){font-size:var(--font-size-heading-2);line-height:var(--line-height-heading-2);letter-spacing:var(--tracking-tight)}
.st-plan-list{display:grid;grid-template-columns:repeat(var(--st-plans),minmax(0,1fr));gap:var(--space-4);align-items:stretch}
.st-plan{display:grid;grid-template-rows:auto auto auto 1fr auto;gap:var(--space-4);padding:var(--space-6);border:var(--border-width-hairline) solid var(--border-hairline);border-radius:var(--radius-lg);background:var(--surface-panel)}
.st-plan.st-popular{border:var(--border-width-selected) solid var(--brand-solid)}
.st-plan-name{display:flex;align-items:center;gap:var(--space-2)}
.st-badge{padding-inline:var(--space-2);border-radius:var(--radius-pill);background:var(--brand-tint);color:var(--brand-ink);font-size:var(--font-size-label);line-height:var(--line-height-label);font-weight:var(--weight-semibold)}
.st-price{display:flex;flex-wrap:wrap;align-items:baseline;gap:var(--space-2)}
.st-price strong{color:var(--text-strong);font-family:var(--font-display);font-size:var(--font-size-heading-1);line-height:var(--line-height-heading-1);font-weight:var(--weight-heading);letter-spacing:var(--tracking-tight)}
.st-points{display:grid;align-content:start;gap:var(--space-2)}
.st-points li{display:flex;align-items:center;gap:var(--space-2);font-size:var(--font-size-body-sm);line-height:var(--line-height-body-sm)}
.st-points .st-icon,.st-yes{color:var(--success-ink)}
.st-no{color:var(--text-muted)}
.st-mark{display:inline-flex}
.st-compare{display:grid;gap:var(--space-4);margin-block-start:var(--space-8)}
.st-table{overflow-x:auto}
.st-table table{inline-size:100%;border-collapse:collapse;font-size:var(--font-size-body);line-height:var(--line-height-body)}
.st-table :is(th,td){padding:var(--space-3) var(--space-4);border-block-end:var(--border-width-hairline) solid var(--border-hairline);color:var(--text-strong);text-align:center}
.st-table thead th{font-weight:var(--weight-semibold)}
.st-table thead th:first-child{color:var(--text-muted);font-size:var(--font-size-label);line-height:var(--line-height-label)}
.st-table :is(thead th:first-child,tbody th){padding-inline-start:0;text-align:start}
.st-table tbody th{color:var(--text-body);font-weight:var(--weight-regular)}
.pp-bar:has(.st-campaign)>nav{display:none}
.st-campaign{display:contents}
.st-campaign .st-button{min-block-size:var(--control-md);padding-inline:var(--space-3)}
@media (max-width:${PHONE}px){
.pp-page:has(.st)>header{padding:var(--space-6) var(--space-4) 0}
.pp-page:has(.st)>.pp-section:not(:has(.st)){padding:var(--space-10) var(--space-4)}
.pp-page:has(.st)>.pp-section:has(.st)>:not(.st){padding-inline:var(--space-4)}
${PROSE}>:is(:first-child,.st+*):not(.st){margin-block-start:var(--space-10)}
${PROSE}>:is(:last-child,:has(+.st)):not(.st){margin-block-end:var(--space-10)}
.st-plan-list{grid-template-columns:minmax(0,1fr)}
.st-table table{font-size:var(--font-size-body-sm);line-height:var(--line-height-body-sm)}
.st-table :is(th,td){padding-inline:var(--space-2)}
.st-campaign .st-button{display:none}
}
`;
