import type { ContentKindDef } from '@buffcore/modules/content';
import { generatedItems } from '@buffcore/modules/generation';
import type { PurposeDef } from '@buffcore/server';
import { z } from 'zod';

/** A tip shown with the notes: one short sentence or two. */
export const tipSchema = z.object({ text: z.string().trim().min(1).max(280) });

/** Longer than this, a tip still saves; set review shows the reason and a run regenerates it. */
export const TIP_MAX = 120;

const text = (tip: unknown) => (tip as { text: string }).text;

/**
 * The `tip` kind with its code checks: each answers a reason, or nothing. A failing check doesn't
 * block a hand save; set review shows it, and a generation run regenerates the tip.
 */
export const tipKind: ContentKindDef = {
  schema: tipSchema,
  description: 'A short tip shown with the notes.',
  checks: {
    length: (tip) =>
      text(tip).length > TIP_MAX
        ? `${text(tip).length} characters; a tip has at most ${TIP_MAX}`
        : undefined,
    no_links: (tip) => (/https?:\/\/|www\./i.test(text(tip)) ? 'has a link' : undefined),
  },
};

/** What a tip run is started with: what the tips are about and how many. */
export const tipRunInput = z.object({
  topic: z.string().trim().min(1).max(200),
  count: z.number().int().min(1).max(10).default(3),
});

/** `content.generate.tip`: writes a set of tips on a topic; with `redo`, rewrites that one. */
export const generateTips: PurposeDef = {
  key: 'content.generate.tip',
  class: 'authoring',
  kind: 'call',
  description: 'Write a set of short tips about using notes.',
  instructions: {
    v1: `Write the number of tips asked for about the topic, for people who keep short notes in the app.
Each tip is one or two plain sentences, at most ${TIP_MAX} characters, with no links. Give each a short key in kebab-case.
With \`redo\`, write only that tip again, keeping its key, and fix every reason given.`,
  },
  output: generatedItems(tipSchema),
};
