// The site sections' styles (P4): semantic tokens only, logical properties only, so the product's
// theme draws light and dark and a right-to-left page mirrors by itself. Every site renderer
// carries the same sheet; the page's head holds it once, after the frame's (publish's
// `rendererCss`). Below 600px, as the frame, sections stack and buttons grow to a finger's size.
//
// The page layout (publish's `pageLayout`) puts each part of a body in a padded column under the
// record's title. A page of sections is drawn edge to edge instead, each section keeping its own
// width (`:has(.st)`); core blocks between sections (a heading and paragraphs: the about page's
// "Our story") sit in the reading column. When a page starts with a hero, the hero is its title:
// the record's title and summary are not drawn again (the frame's "This page is in English" note
// stays). A browser without `:has()` shows the record's title above the sections.
import { PAGE_CSS } from './styles-page.ts';

const PHONE = 599;

export const SITE_CSS = `${PAGE_CSS}
.st{color:var(--text-body)}
.st-wrap{display:grid;gap:var(--space-8);max-inline-size:72rem;margin-inline:auto;padding:var(--space-16) var(--space-6)}
.st-narrow{max-inline-size:48rem}
.st-sunken{background:var(--surface-sunken);border-block:var(--border-width-hairline) solid var(--border-hairline)}
.st :is(h1,h2,h3,p,ul,ol,figure,blockquote){margin:0}
.st :is(ul,ol){padding:0;list-style:none}
.st-head{display:grid;gap:var(--space-3);text-align:center}
.st .st-head h2,.st-band h2,.st-text h2{color:var(--text-strong);font-family:var(--font-display);font-size:var(--font-size-heading-2);line-height:var(--line-height-heading-2);font-weight:var(--weight-heading);letter-spacing:var(--tracking-tight)}
.st .st-head p,.st-hero p{color:var(--text-muted);font-size:var(--font-size-body-lg);line-height:var(--line-height-body-lg)}
.st h3{color:var(--text-strong);font-family:var(--font-display);font-size:var(--font-size-title);line-height:var(--line-height-title);font-weight:var(--weight-heading)}
.st-icon{flex:none}
.st-icon-sm{inline-size:var(--icon-sm);block-size:var(--icon-sm)}
.st-icon-md{inline-size:var(--icon-md);block-size:var(--icon-md)}
.st-button{display:inline-flex;align-items:center;justify-content:center;gap:var(--space-2);min-block-size:var(--control-lg);padding-inline:var(--space-5);border-radius:var(--radius-control);border:var(--border-width-control) solid transparent;font-size:var(--font-size-body-sm);font-weight:var(--weight-semibold);text-decoration:none}
.st-primary{background:var(--brand-solid);color:var(--brand-on-solid)}
.st-secondary{background:var(--surface-panel);color:var(--text-strong);border-color:var(--border-control)}
.st-buttons{display:flex;flex-wrap:wrap;gap:var(--space-3)}
.st-picture{overflow:hidden;border-radius:var(--radius-lg);background:var(--surface-sunken)}
.st-picture img{display:block;inline-size:100%;block-size:100%;max-inline-size:none;object-fit:cover;border-radius:0}
.st-photo{aspect-ratio:4/3}
.st-wide{aspect-ratio:16/9}
.st-hero .st-wrap{align-items:center;gap:var(--space-12)}
.st-hero-words{display:grid;gap:var(--space-6);justify-items:start}
.st-hero :is(h1,h2){max-inline-size:40rem;color:var(--text-strong);font-family:var(--font-display);font-size:var(--font-size-display);line-height:var(--line-height-display);font-weight:var(--weight-heading);letter-spacing:var(--tracking-tight)}
.st-hero p{max-inline-size:36rem}
.st-split .st-wrap{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
.st-centered .st-hero-words{justify-items:center;text-align:center}
.st-centered .st-buttons{justify-content:center}
.st-grid{display:grid;gap:var(--space-4)}
.st-cols-1{grid-template-columns:minmax(0,1fr)}
.st-cols-2{grid-template-columns:repeat(2,minmax(0,1fr))}
.st-cols-3{grid-template-columns:repeat(3,minmax(0,1fr))}
.st-feature{display:grid;align-content:start;gap:var(--space-2);padding:var(--space-6);border:var(--border-width-hairline) solid var(--border-hairline);border-radius:var(--radius-lg);background:var(--surface-panel)}
.st-feature-icon{display:grid;place-items:center;inline-size:var(--control-lg);block-size:var(--control-lg);margin-block-end:var(--space-2);border-radius:var(--radius-md);background:var(--brand-tint);color:var(--brand-ink)}
.st-feature p,.st-step-words p,.st-card-text,.st-who span,.st-plan-text,.st-price span{color:var(--text-muted);font-size:var(--font-size-body-sm);line-height:var(--line-height-body-sm)}
.st-step-list{display:grid;grid-template-columns:repeat(var(--st-steps),minmax(0,1fr));gap:var(--space-8)}
.st-step-list>li{display:grid;align-items:start;gap:var(--space-3)}
.st-step-n{display:grid;place-items:center;inline-size:var(--control-md);block-size:var(--control-md);border-radius:var(--radius-pill);background:var(--brand-solid);color:var(--brand-on-solid);font-weight:var(--weight-bold)}
.st-step-words{display:grid;gap:var(--space-1)}
.st-quote figure{display:grid;gap:var(--space-6);text-align:center}
.st-quote blockquote{color:var(--text-strong);font-family:var(--font-display);font-size:var(--font-size-heading-2);line-height:var(--line-height-heading-2);font-weight:var(--weight-heading)}
.st-quote figcaption{display:flex;align-items:center;justify-content:center;gap:var(--space-3)}
.st-avatar{display:grid;place-items:center;inline-size:var(--control-lg);block-size:var(--control-lg);border-radius:var(--radius-pill);background:var(--brand-tint-strong);color:var(--brand-ink);font-weight:var(--weight-semibold)}
.st-who{display:grid;text-align:start}
.st-who strong{color:var(--text-strong);font-weight:var(--weight-semibold)}
.st-faq-list{display:grid;border-block-start:var(--border-width-hairline) solid var(--border-hairline)}
.st-faq-list details{border-block-end:var(--border-width-hairline) solid var(--border-hairline)}
.st-faq-list summary{display:flex;align-items:center;justify-content:space-between;gap:var(--space-4);min-block-size:var(--target);padding-block:var(--space-4);color:var(--text-strong);font-size:var(--font-size-body-lg);line-height:var(--line-height-body-lg);font-weight:var(--weight-semibold);list-style:none;cursor:pointer}
.st-faq-list summary::-webkit-details-marker{display:none}
.st-faq-list details[open]>summary .st-icon{transform:rotate(180deg)}
.st-answer{display:grid;gap:var(--space-2);padding-block-end:var(--space-5);color:var(--text-muted);font-size:var(--font-size-body-lg);line-height:var(--line-height-body-lg)}
.st-card{display:grid;align-content:start;block-size:100%;overflow:hidden;border:var(--border-width-hairline) solid var(--border-hairline);border-radius:var(--radius-lg);background:var(--surface-panel);color:var(--text-body);text-decoration:none}
a.st-card:hover{border-color:var(--border-default)}
.st-card .st-picture{border-radius:0}
.st-card-words{display:grid;gap:var(--space-2);padding:var(--space-6)}
.st-card-pictured .st-card-words{padding:var(--space-4) var(--space-5) var(--space-5)}
.st-card-label{color:var(--brand-ink);font-size:var(--font-size-label);line-height:var(--line-height-label);font-weight:var(--weight-semibold)}
.st-card-title{color:var(--text-strong);font-family:var(--font-display);font-size:var(--font-size-title);line-height:var(--line-height-title);font-weight:var(--weight-heading)}
.st-band{max-inline-size:72rem;margin-inline:auto;padding-inline:var(--space-6)}
.st-band-box{display:flex;align-items:center;gap:var(--space-6);margin-block:var(--space-16);padding:var(--space-10);border-radius:var(--radius-lg)}
.st-band-box.st-brand{background:var(--brand-solid)}
.st-band-box.st-quiet{background:var(--surface-sunken);border:var(--border-width-hairline) solid var(--border-hairline)}
.st-band-words{display:grid;flex:1;gap:var(--space-2)}
.st-band-box.st-brand :is(h2,p){color:var(--brand-on-solid)}
.st-band-box.st-quiet p{color:var(--text-muted)}
.st-band p{font-size:var(--font-size-body-lg);line-height:var(--line-height-body-lg)}
@media (max-width:${PHONE}px){
.st-wrap{gap:var(--space-6);padding:var(--space-10) var(--space-4)}
.st-hero .st-wrap{gap:var(--space-8)}
.st-hero :is(h1,h2){font-size:var(--font-size-heading-1);line-height:var(--line-height-heading-1)}
.st-split .st-wrap,.st-cols-2,.st-cols-3,.st-step-list{grid-template-columns:minmax(0,1fr)}
.st-step-list{gap:var(--space-6)}
.st-step-list>li{grid-template-columns:auto 1fr}
.st-quote blockquote{font-size:var(--font-size-heading-3);line-height:var(--line-height-heading-3)}
.st-band{padding-inline:var(--space-4)}
.st-band-box{flex-direction:column;align-items:flex-start;margin-block:var(--space-10);padding:var(--space-6)}
.st-button{min-block-size:var(--target)}
}
`;
