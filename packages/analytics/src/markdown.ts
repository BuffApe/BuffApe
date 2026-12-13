// The public list of events, as Markdown, from the declarations. `docs/EVENTS_LIST.md` is this
// text; `pnpm --filter @buffcore/analytics events-list` writes it, and a test fails when it drifts.
import { EVENTS, type Prop, rangeLabels, SURFACES } from './events.ts';
import { NOT_SENT_YET, unsentEvent } from './not-sent.ts';

const code = (values: readonly string[]) => values.map((v) => `\`${v}\``).join(', ');

function describe(prop: Prop): string {
  switch (prop.kind) {
    case 'choice':
      return `one of ${code(prop.values)}`;
    case 'range':
      return `${prop.unit}, as a range: ${code(rangeLabels(prop.bounds))}`;
    case 'flag':
      return 'yes or no';
    case 'count':
      return 'a whole number';
    case 'version':
      return 'a version, such as `0.8.54`';
    case 'install':
      return 'an install ID';
  }
}

/** The whole page. */
export function eventsMarkdown(): string {
  const lines = [
    '# The usage events',
    '',
    '<!-- Written by `pnpm --filter @buffcore/analytics events-list` from `packages/analytics/src/events.ts`. Do not edit by hand. -->',
    '',
    'When a person turns usage sharing on, the studio and `ape` send these events, and nothing else: `@buffcore/analytics` drops anything this list does not hold, on the computer and at the home. Every value comes from a fixed list, a range, a flag, a count or a version; never code, app data, prompts, file names, paths, links or keys. The one exception is `install_merged`, which names the install ID it replaced.',
    '',
    `Every event carries \`surface\`: one of ${code(SURFACES)} (\`terminal\` is a person typing \`ape\`; \`agent\` is an agent running \`ape\` or calling \`ape mcp\`).`,
    '',
    '| Event | What it means | Properties |',
    '|---|---|---|',
  ];
  for (const [name, event] of Object.entries(EVENTS)) {
    if (unsentEvent(name)) continue;
    const props = Object.entries<Prop>(event.props)
      .map(([key, prop]) => `\`${key}\`: ${describe(prop)}`)
      .join('<br>');
    lines.push(`| \`${name}\` | ${event.about} | ${props} |`);
  }
  lines.push(
    '',
    '## Not sent yet',
    '',
    "These are on the list, but nothing sends them yet: the studio's pieces for them are still to come.",
    '',
  );
  for (const entry of NOT_SENT_YET)
    lines.push(
      'prop' in entry
        ? `- \`${entry.event}\` with \`${entry.prop}\` ${code(entry.values)}`
        : `- \`${entry.event}\`: ${EVENTS[entry.event].about}`,
    );
  return `${lines.join('\n')}\n`;
}
