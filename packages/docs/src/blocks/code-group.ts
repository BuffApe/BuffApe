// A code group: one or more files of code, one shown at a time under its label (npm, pnpm), with
// no script and no highlighting: the code is escaped and shown as written. A file's language, when
// given, is marked on its `<pre>` for a later highlighter; code reads left to right in any language.
import { html } from '@buffcore/publish';
import { z } from 'zod';
import { docsBlock, line, tabList, tabSet } from './parts.ts';

export const codeGroup = docsBlock({
  name: 'code_group',
  settings: z
    .object({
      title: line(100).optional(),
      files: tabList(
        z
          .object({
            label: line(40),
            language: z
              .string()
              .regex(/^[a-z0-9+#-]{1,30}$/, 'lowercase letters, digits, +, # or -')
              .optional(),
            code: z.string().max(20_000),
          })
          .strict(),
      ),
    })
    .strict(),
  render: (settings, context) =>
    tabSet(
      'code',
      context,
      settings,
      settings.files.map((file) => ({
        label: file.label,
        panel: html`<pre dir="ltr"${file.language ? html` data-language="${file.language}"` : ''}><code translate="no">${file.code}</code></pre>`,
      })),
    ),
});
