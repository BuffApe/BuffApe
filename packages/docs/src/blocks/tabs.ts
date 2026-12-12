// Tabs: the same thing said several ways (macOS, Windows, Linux), one panel at a time, each in
// Markdown. They switch without JavaScript (`tabSet`).
import { z } from 'zod';
import { docsBlock, line, rich, richText, tabList, tabSet } from './parts.ts';

export const tabs = docsBlock({
  name: 'tabs',
  settings: z
    .object({
      title: line(100).optional(),
      tabs: tabList(z.object({ label: line(40), text: richText() }).strict()),
    })
    .strict(),
  render: (settings, context) =>
    tabSet(
      'tabs',
      context,
      settings,
      settings.tabs.map((tab) => ({ label: tab.label, panel: rich(tab.text) })),
    ),
});
