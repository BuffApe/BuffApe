// Only the home-first prototype loads these rules; phones keep the flowing layout.
const desktop = '[data-prototype-layout]:not([data-layout="narrow"])';
const top = `${desktop} [data-studio-top-bar]`;
const page = `${desktop} [data-page-header]`;

/**
 * Ready desktop slots, in order (token/viewport heights, never text measurements):
 * top bar = control-lg + max(control-md, target) + space-1 + 2*space-2 + border;
 * page = caption + heading-3 + body-sm + 2*space-1; draft = caption;
 * app chrome = control-lg; iframe = its viewport clamp; journey heading = body;
 * Play = control-lg per pair of journeys, with space-2 between rows.
 * Page gaps are space-3. Long labels use ellipsis and their full title. Expanded
 * unavailable reasons keep their existing buttons/content in a scrollable slot.
 */
export const PROTOTYPE_HOME_LAYOUT = `
${desktop} {
  --prototype-summary: max(var(--control-md), var(--target));
  --prototype-top: calc(var(--control-lg) + var(--prototype-summary) + var(--space-1) + 2 * var(--space-2) + var(--border-width-hairline));
  grid-template-rows: var(--prototype-top) minmax(0, 1fr) !important;
}
${top} {
  box-sizing: border-box;
  block-size: var(--prototype-top);
  min-block-size: var(--prototype-top);
  max-block-size: var(--prototype-top);
  flex-wrap: nowrap !important;
}
${top} > strong, ${top} > span, ${top} > button {
  min-inline-size: 0;
}
${top} > button {
  block-size: var(--control-lg);
  max-block-size: var(--control-lg);
}
${top} fieldset {
  block-size: calc(var(--control-lg) + var(--prototype-summary) + var(--space-1));
  align-content: start;
  overflow: auto;
}
${top} fieldset > button {
  block-size: var(--control-lg);
  min-block-size: var(--control-lg);
  max-block-size: var(--control-lg);
}
${top} fieldset button[aria-expanded] {
  block-size: var(--prototype-summary);
  min-block-size: var(--prototype-summary);
  max-block-size: var(--prototype-summary);
}
${top} [data-chrome-line], ${top} fieldset button[aria-expanded] > span {
  display: block;
  min-inline-size: 0;
  block-size: var(--line-height-body);
  line-height: var(--line-height-body);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
${desktop} [data-page-content] {
  gap: var(--space-3) !important;
}
${page} {
  display: grid !important;
  grid-template-rows: var(--line-height-caption) var(--line-height-heading-3) var(--line-height-body-sm);
  block-size: calc(var(--line-height-caption) + var(--line-height-heading-3) + var(--line-height-body-sm) + 2 * var(--space-1));
  gap: var(--space-1) !important;
}
${page} > nav { grid-row: 1; min-inline-size: 0; }
${page} > div { grid-row: 2; min-inline-size: 0; flex-wrap: nowrap !important; }
${page} > span { grid-row: 3; line-height: var(--line-height-body-sm); }
${page} > nav > span, ${page} h1, ${page} > span {
  min-inline-size: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
${page} > nav > span { block-size: var(--line-height-caption); }
${page} h1 { block-size: var(--line-height-heading-3); }
${page} > span { block-size: var(--line-height-body-sm); }
${desktop} [data-prototype-draft] {
  block-size: var(--line-height-caption);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
${desktop} [data-prototype-header] {
  block-size: var(--control-lg);
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 2fr) minmax(0, 2fr) !important;
}
${desktop} [data-prototype-header] > span { min-inline-size: 0; }
${desktop} [data-prototype-header] > strong,
${desktop} [data-prototype-header] a > span,
${desktop} [data-prototype-header] button > span {
  block-size: var(--line-height-body);
  line-height: var(--line-height-body);
}
${desktop} [data-section="journeys"] > strong {
  block-size: var(--line-height-body);
  line-height: var(--line-height-body);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
`;
