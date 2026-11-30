import {
  type AgentAssignment,
  type AgentsFile,
  agentAssignmentSchema,
  WORK,
} from '@buffcore/contracts/workbench';
import { readAgentsFile, writeAgentsFile } from '../agents-file.ts';
import { supportedChoices } from './chat/supported-choices.ts';
import { modelForAgent } from './chat/turn-overrides.ts';
import { factsChanged, mergeEvent } from './merge-events.ts';
import type { UiRoute } from './routes.ts';

async function saveAssignment(root: string, { role, agent }: AgentAssignment, local: boolean) {
  const previous = await readAgentsFile(root).catch((error: unknown) => {
    // The local route can still repair a damaged file.
    if (local && error instanceof Error && error.message === 'agents_file_invalid') return null;
    throw error;
  });
  const before: AgentsFile = previous ?? { default: 'claude', work: {}, level: 'guide' };
  const prior = role === 'loop' ? before.default : (before.work[role] ?? null);
  if (previous && prior === agent) return;

  const file = { ...before, work: { ...before.work } };
  if (role === 'loop') file.default = agent;
  else if (agent === null) delete file.work[role];
  else file.work[role] = agent;

  for (const work of WORK) {
    const after = file.work[work] ?? file.default;
    if ((before.work[work] ?? before.default) === after) continue;
    const model = file.model?.[work];
    if (model && modelForAgent(after, model, true) !== model) delete file.model?.[work];
    const effort = file.effort?.[work];
    // A reassignment has no version proof for version-gated choices.
    if (effort && effort !== 'auto' && !supportedChoices(after).effort.values.includes(effort))
      delete file.effort?.[work];
  }
  await writeAgentsFile(root, file);
  factsChanged('levels', 'unsaved');
  if (file.level !== 'auto') mergeEvent('level', root);
}

/** The UI server checks the viewer's settings right before this handler. */
export function agentsRoute(root: string): UiRoute {
  // Each request applies to the file left by the preceding assignment.
  let pending = Promise.resolve();
  return {
    method: 'POST',
    path: '/api/agents',
    right: 'settings',
    handle: async ({ body, level }) => {
      const assignment = agentAssignmentSchema.parse(await body());
      const write = pending.then(() => saveAssignment(root, assignment, !level));
      pending = write.catch(() => {});
      await write;
      return { status: 202, body: { ok: true } };
    },
  };
}
