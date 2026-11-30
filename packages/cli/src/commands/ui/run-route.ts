import { join } from 'node:path';
import { workbenchApi } from '@buffcore/contracts/workbench';
import { z } from 'zod';
import { context, defaultMergeTools } from '../change-merge.ts';
import { phonePeerRefusal } from '../phone-peers.ts';
import type { ReviewProof } from '../prototype/review-snapshot.ts';
import { type CommandSpec, commandFor, commandT as t } from './commands.ts';
import { runRelease } from './deploy-run.ts';
import { hostRecord } from './host-record.ts';
import { retryAfterMerge } from './post-merge.ts';
import { LinkedCheckout } from './prototype-review.ts';
import type { UiRoute } from './routes.ts';
import type { Plan, UiServerOptions } from './server.ts';
import { diagnosticsText } from './snapshot-view.ts';

const RunBody = z.object({
  id: z.string().max(200),
  server: z
    .object({
      destination: z.string().max(300),
      addressKind: z.enum(['domain', 'network']),
      address: z.string().max(300),
    })
    .optional(),
});
export function runRoute(
  options: UiServerOptions,
  record?: (change: string) => ReviewProof,
): UiRoute {
  const { runner } = options;
  const accepted = { status: 202, body: { ok: true } };
  return {
    method: 'POST',
    path: workbenchApi.run,
    right: 'build',
    handle: async (request) => {
      const { body, identity, approval } = request;
      const { id, server: form } = RunBody.parse(await body());
      const plan = await planForRun(options, id);
      const spec = commandFor(id, {
        seeds: plan.seeds,
        changes: plan.changes.map((c) => c.id),
        server: form,
      });
      if (!spec) return { status: 400, body: { error: t('ui.run.unknown', { id }) } };
      if (id.startsWith('version:')) {
        const refusal = await versionRun(options, id, spec, request, record);
        if (refusal) return refusal;
      }
      if (id.startsWith('change:')) {
        const change = id.slice('change:'.length);
        const place = await context(runner.cwd, change, defaultMergeTools.git).catch(
          () => undefined,
        );
        if (place) spec.cwd = join(place.tree.path, place.offset);
      }
      if (id === 'snapshot') {
        const retry = await retryAfterMerge(runner.cwd);
        if (typeof retry === 'object')
          return {
            status: 409,
            body: { error: diagnosticsText(retry.diagnostics) },
          };
        if (retry) return accepted;
      }
      if (id.split(':')[0] === 'deploy')
        return runRelease(runner, id, spec, { identity, approval });
      const refusal = phoneBuildRefusal(runner.cwd, id);
      if (refusal || !runner.run(id, spec))
        return { status: 409, body: { error: refusal ?? t('ui.run.running', { id }) } };
      return accepted;
    },
  };
}

/** A phone build was asked for, so its peers are checked whatever the config's list reads as. */
function phoneBuildRefusal(root: string, id: string) {
  if (id === 'build:ios' || id === 'build:android')
    return phonePeerRefusal(root, [id === 'build:ios' ? 'ios' : 'android']);
}

async function planForRun(options: UiServerOptions, id: string): Promise<Plan> {
  const plan = options.plan();
  const [kind, arg] = id.split(/:(.*)/s);
  const change = kind === 'compare' ? arg?.split(':')[0] : arg;
  const unknown =
    kind === 'seed'
      ? arg && !plan.seeds.includes(arg)
      : ['change', 'version', 'compare'].includes(kind ?? '') &&
        change &&
        !plan.changes.some((entry) => entry.id === change);
  if (!unknown) return plan;
  try {
    return await (options.refreshPlan ? options.refreshPlan() : options.plan());
  } catch {
    return plan;
  }
}

async function versionRun(
  options: UiServerOptions,
  id: string,
  spec: CommandSpec,
  request: Parameters<UiRoute['handle']>[0],
  record?: (change: string) => ReviewProof,
) {
  try {
    if (!record) throw new Error();
    spec.reviewProof = record(id.slice('version:'.length));
    spec.cwd = spec.reviewProof.checkout;
    if (request.save) return hostRecord(options.runner, id, spec.reviewProof, request);
  } catch (error) {
    const linked = error instanceof LinkedCheckout;
    return { status: 409, body: { error: linked ? error.message : t('ui.snapshot.proof') } };
  }
}
