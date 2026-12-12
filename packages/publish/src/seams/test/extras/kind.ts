// The `ape-content-kind` skill's example, as a product writes it: case studies under /cases.
import type { RecordKindDef } from '@buffcore/contracts/content';
import { z } from 'zod';
import { recordKind, recordPages } from '../../../server.ts';

export const caseStudy: RecordKindDef = {
  kind: 'case_study',
  layout: 'site',
  pathPrefix: '/cases',
  listed: true,
  fields: { client: z.string().max(120).optional() },
  blocks: ['paragraph', 'heading', 'image', 'extras.before_after'],
};

export const caseStudyKind = recordKind(caseStudy);
export const caseStudyPages = recordPages([caseStudy]);
