import { z } from 'zod';
import { approvalSchema } from './approvals.ts';
import { firstSurfaceSchema } from './workbench-comp.ts';

const changeId = z.string().regex(/^C-\d{3,}$/);
export const changePlacesApprovalBody = z.strictObject({
  kind: z.literal('places'),
  change: changeId,
});
const placeGrantSchema = z.object({
  extension: z.string(),
  package: z.string(),
  reads: z.array(z.string()),
  host: z.string(),
  approved: z.boolean(),
});
export type PlaceGrant = z.infer<typeof placeGrantSchema>;
const changePlacesSchema = z.object({
  revision: z.string(),
  grants: z.array(placeGrantSchema),
  signerAllowed: z.boolean().optional(),
});
export type ChangePlaces = z.infer<typeof changePlacesSchema>;

// Match the studio's saved-section reader: bounded text, never arbitrary Markdown objects.
const savedText = z.string().max(4000);
const savedLines = z.array(savedText).max(100);

/**
 * The one rule for which prerequisite coding has: a change needs its approved prototype unless its
 * header says `noScreens: true`. A missing, unreadable or any other declaration needs it too. The
 * studio's pages and the server's coding approval both ask this.
 */
export const changeNeedsPrototype = (change?: { noScreens?: unknown }): boolean =>
  change?.noScreens !== true;

/**
 * What the plan says of each capability the product needs (`plan/extensions.md`): use what exists,
 * improve a catalog extension, build it to share as an extension, request it from BuffCore, or
 * build it for this product only.
 */
export const PLAN_EXTENSION_KINDS = [
  'use',
  'improve',
  'build to share',
  'request',
  'product only',
] as const;
export type PlanExtensionKind = (typeof PLAN_EXTENSION_KINDS)[number];

/** The product's own loop files, reread on each studio poll. */
export const planFactsSchema = z.object({
  /** The lines of `plan/not-this.md` (what the product will not do); null when the file is absent. */
  notThis: z.array(savedText).max(50).nullable().optional(),
  brief: z
    .object({
      sections: z.record(z.string(), z.string()),
      kind: z.enum(['b2b', 'b2c']).optional(),
      /**
       * Each answered section in file order: its `> Summary:` lines (the studio's short form) and
       * its whole Markdown, for reading. Shown as text, never as HTML.
       */
      parts: z
        .array(z.object({ heading: z.string(), summary: z.array(z.string()), text: z.string() }))
        .optional(),
    })
    .nullable(),
  milestones: z.array(z.object({ name: z.string(), changes: z.array(z.string()) })),
  /** `plan/extensions.md`'s lines with a known kind, in file order; absent without the file. */
  extensions: z
    .array(
      z.object({
        kind: z.enum(PLAN_EXTENSION_KINDS),
        name: savedText,
        why: savedText.optional(),
        /** What building it to share costs beyond building it inside the product, in words. */
        extra: savedText.optional(),
      }),
    )
    .max(100)
    .optional(),
  changes: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      milestone: z.string(),
      journey: z.string().min(1).optional(),
      type: z.string(),
      dependsOn: z.array(z.string()),
      touches: z.array(z.string()),
      /** The header says the change has no screens (`noScreens: true`): it needs no prototype. */
      noScreens: z.literal(true).optional(),
      branch: z.string(),
      /** Places declared on the change's branch, with their committed approval status. */
      places: changePlacesSchema.optional(),
      /** Main's history confirms a completed change, including one saved directly on main. */
      state: z.enum(['planned', 'started', 'merged']),
      /** The only known completion evidence is a trailer or doneIn on main's own line. */
      completedOnMain: z.literal(true).optional(),
      /** The newest prototype's ancestry. Null means Git could not confirm it. */
      latestPrototypeOnMain: z.boolean().nullable().optional(),
      /** The change's own file, relative to the product (UX-039). */
      file: z.string().optional(),
      /** Its steps and its "done when", as its file lists them (UX-039). */
      steps: z.array(z.string()).optional(),
      done: z.array(z.string()).optional(),
      goal: savedText.optional(),
      scope: savedLines.optional(),
      screens: savedLines.optional(),
      data: savedLines.optional(),
      checks: savedLines.optional(),
      /** The bounded preview omits content; read the source file for the rest. */
      truncated: z.boolean().optional(),
    }),
  ),
  journeys: z.array(
    z.object({
      role: z.string(),
      where: z.string(),
      names: z.array(z.string()),
      steps: z.record(z.string(), z.array(z.string())).optional(),
      /** Some per-name details were omitted by the preview limit, not absent in the file. */
      detailsTruncated: z.boolean().optional(),
      /** Per-name details keep the existing actor/surface grouping and steps unchanged. */
      details: z
        .array(
          z.object({
            name: savedText,
            base: savedText.optional(),
            alternate: savedLines.optional(),
            failure: savedLines.optional(),
            /** The template saves these together; do not guess which path is which. */
            branches: savedLines.optional(),
            end: savedText.optional(),
            truncated: z.boolean().optional(),
          }),
        )
        .max(100)
        .optional(),
    }),
  ),
  theme: z.string().optional(),
  /** Navigation intent only; absent on products that have not started Structure. */
  structure: z
    .object({
      rows: z.array(
        z.object({
          section: z.string(),
          screen: z.string(),
          who: z.string(),
          place: z.string(),
          main: z.boolean(),
          /** The change that adds this first screen, while its route does not exist yet. */
          planned: z.string().optional(),
        }),
      ),
      notes: z.array(z.string()),
      /** Which surface comes first (`Surface:` in its header); absent is desktop. */
      surface: firstSurfaceSchema.optional(),
      problem: savedText.optional(),
    })
    .nullable()
    .optional(),
  /** The product's Direction section in design/DESIGN.md; independent of its base preset. */
  themeDirection: z.string().optional(),
  /** The product's Voice section in design/DESIGN.md; absent means no voice claim (FU30). */
  themeVoice: z.string().optional(),
  brand: approvalSchema.nullable(),
  /** A brand approval exists but no longer matches the product's theme or DESIGN.md (an edit, or the old preset-only format): the card says why and asks again (FU23). */
  brandChanged: z.boolean().optional(),
  /** The product's own resolved colors the brand card draws (FU23): the same semantic token names the card draws today, with the product's values. Its base is `theme`. */
  themeColors: z.record(z.string(), z.string()).optional(),
  /** The brand fingerprint the card's themeColors were drawn with; the card sends it back with Approve (FU23). */
  themeFingerprint: z.string().optional(),
  /** The product theme's own key: the look in `looks` it is, once one is picked. */
  themeKey: z.string().optional(),
  /** The Brand step's study of products like this one (design/references.md). */
  study: z
    .object({
      /** The products it captured, by the folder their pictures are in. */
      products: z.array(z.string()).max(40),
      /** Products it skipped (closed to visits, behind a sign-in, or out of reach). */
      skipped: z.number().int().min(0),
      /** It wrote down what people expect, beside the pictures. */
      learned: z.boolean(),
    })
    .optional(),
  /** The Brand step's three looks of the product's own (design/looks.ts). */
  looks: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        /** The starter it extends: what approval names. */
        base: z.string(),
        line: z.string(),
        voice: z.string(),
        type: z.string(),
        radius: z.number(),
        /** brand-solid, brand-tint, surface-page and text-strong, in light mode. */
        colors: z.record(z.string(), z.string()),
        /** The JSON of its change from the starter, for the app to draw it before it is the theme. */
        preview: z.string(),
      }),
    )
    .max(3)
    .optional(),
  /** The planning files Save this step would commit now (UX-008): changed or new, as the save itself picks them. */
  unsaved: z.array(z.string()).optional(),
});
export type PlanFacts = z.infer<typeof planFactsSchema>;

/**
 * A person's click on this computer's studio approves the direction they looked at. Every starter
 * theme is a direction; the first three are the ones the Brand step offers.
 */
export const BRAND_DIRECTIONS = ['clear', 'warm', 'bold', 'neutral', 'soft'] as const;
/** The directions the Brand step offers a product, beside the one it already starts from. */
export const OFFERED_DIRECTIONS = BRAND_DIRECTIONS.slice(0, 3);
export const brandApprovalBody = z.object({
  kind: z.literal('brand'),
  direction: z.enum(BRAND_DIRECTIONS),
  /** The fingerprint of what the card showed; the server refuses one that is no longer current (FU23). */
  fingerprint: z.string().min(1),
});
