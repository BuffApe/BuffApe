import {
  discardAiProfileDraft,
  getAiProfileDraft,
  getAiProfileHistory,
  getAiProfileReplay,
  listAiProfiles,
  publishAiProfile,
  rollBackAiProfile,
  saveAiProfileDraft,
  startAiProfileReplay,
} from '@buffcore/contracts/ai';
import { handle } from '@buffcore/server';
import { replayComparison } from './comparison.ts';
import { discardDraft, draftPage, listProfiles, profileHistory, saveDraft } from './drafts.ts';
import { publishDraft, rollBack } from './publish.ts';
import { startReplay } from './replay.ts';

/** AI › Profiles (Owner): the server audits every write with who made it. */
export const profileRoutes = [
  handle(listAiProfiles, (_, ctx) => listProfiles(ctx)),
  handle(getAiProfileHistory, ({ params }, ctx) => profileHistory(ctx, params.purpose)),
  handle(getAiProfileDraft, ({ params }, ctx) => draftPage(ctx, params.purpose)),
  handle(saveAiProfileDraft, ({ params, body }, ctx) => saveDraft(ctx, params.purpose, body)),
  handle(discardAiProfileDraft, ({ params }, ctx) => discardDraft(ctx, params.purpose)),
  handle(startAiProfileReplay, ({ params }, ctx) => startReplay(ctx, params.purpose)),
  handle(getAiProfileReplay, ({ params }, ctx) => replayComparison(ctx, params.purpose)),
  handle(publishAiProfile, ({ params }, ctx) => publishDraft(ctx, params.purpose)),
  handle(rollBackAiProfile, ({ params, body }, ctx) => rollBack(ctx, params.purpose, body.version)),
];
