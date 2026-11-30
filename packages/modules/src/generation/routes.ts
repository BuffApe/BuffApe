import {
  cancelGenerationRun,
  estimateGenerationRun,
  getGenerationRun,
  getProvenance,
  getQaReport,
  listGenerationKinds,
  listGenerationRuns,
  sendBackGenerationItem,
  startGenerationRun,
  translateContentSet,
} from '@buffcore/contracts/generation';
import { handle } from '@buffcore/server';
import { generationConfig } from './config.ts';
import { estimateRun } from './estimate.ts';
import * as provenance from './provenance.ts';
import { sendBackItem } from './regenerate.ts';
import { getQaReport as qaReport } from './report.ts';
import * as runs from './runs.ts';
import { startTranslation } from './translate.ts';

export const routes = [
  handle(listGenerationKinds, async (_, ctx) => ({
    items: Object.entries(generationConfig(ctx.app).kinds).map(([kind, k]) => ({
      kind,
      purpose: k.purpose,
    })),
  })),
  handle(estimateGenerationRun, async ({ query }, ctx) => ({
    estimate: await estimateRun(ctx, query.kind),
  })),
  handle(startGenerationRun, ({ body }, ctx) => runs.startRun(ctx, body)),
  handle(translateContentSet, ({ params, body }, ctx) => startTranslation(ctx, params.setId, body)),
  handle(listGenerationRuns, ({ query }, ctx) => runs.listRuns(ctx, query)),
  handle(getGenerationRun, ({ params }, ctx) => runs.getRun(ctx, params.runId)),
  handle(cancelGenerationRun, ({ params }, ctx) => runs.cancelRun(ctx, params.runId)),
  handle(getQaReport, async ({ params }, ctx) => ({ report: await qaReport(ctx, params.setId) })),
  handle(sendBackGenerationItem, ({ params, body }, ctx) =>
    sendBackItem(ctx, params.versionId, body.note),
  ),
  handle(getProvenance, ({ params }, ctx) => provenance.getProvenance(ctx, params.versionId)),
];
