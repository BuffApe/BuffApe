import { aiCallTotals, getAiCall, getAiUsage, listAiCalls } from '@buffcore/contracts/ai';
import { handle } from '@buffcore/server';
import { callTotals, listCalls, openCall } from './calls.ts';
import { profileRoutes } from './profile-routes.ts';
import { aiUsage } from './usage.ts';

export const routes = [
  handle(listAiCalls, ({ query }, ctx) => listCalls(ctx, query)),
  handle(aiCallTotals, ({ query }, ctx) => callTotals(ctx, query)),
  handle(getAiCall, ({ params }, ctx) => openCall(ctx, params.callId)),
  handle(getAiUsage, ({ query }, ctx) => aiUsage(ctx, query.days)),
  ...profileRoutes,
];
