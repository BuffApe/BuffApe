import {
  type AgentAssignment,
  type AgentId,
  type AgentsFile,
  agentAssignmentSchema,
  agentRow,
  WORK,
} from '@buffcore/contracts/workbench';
import { agentConnected } from '../../usage-events.ts';
import { mainAgentsRoot, readAgentsFile, writeAgentsFile } from '../agents-file.ts';
import { supportedChoices } from './chat/supported-choices.ts';
import { modelForAgent } from './chat/turn-overrides.ts';
import { factsChanged, mergeEvent } from './merge-events.ts';
import { afterLevel } from './merge-withdraw.ts';
import type { UiRoute } from './routes.ts';
import { withStudioSave } from './save-route.ts';

type Assignment = Exclude<AgentAssignment, { role: 'added' }>;
type Added = Extract<AgentAssignment, { role: 'added' }>;

async function readBefore(root: string, local: boolean) {
  return readAgentsFile(root).catch((error: unknown) => {
    // The local route can still repair a damaged file.
    if (local && error instanceof Error && error.message === 'agents_file_invalid') return null;
    throw error;
  });
}

async function written(root: string, file: AgentsFile) {
  await writeAgentsFile(root, file);
  factsChanged('levels', 'unsaved');
  if (file.level !== 'auto') mergeEvent('level', root);
  await afterLevel(root);
}

/** A job whose agent changed drops a model or effort the new agent cannot take. */
function dropStale(before: AgentsFile, file: AgentsFile) {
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
}

const fresh = (): AgentsFile => ({ default: 'claude', work: {}, level: 'guide' });

/**
 * Add, or remove, an agent beside the three direct ones; it applies once committed on main.
 * Removing one puts every job it held back to the default, so no job names an agent not added.
 * The default itself is never removed: the loop would name an agent not added.
 */
async function saveAdded(root: string, { agent, on }: Added, local: boolean) {
  const previous = await readBefore(root, local);
  const before = previous ?? fresh();
  if (!on && before.default === agent) return 'agent_is_default';
  const kept = (before.added ?? []).filter((id) => id !== agent);
  const added = on ? [...kept, agent] : kept;
  const held = on ? [] : WORK.filter((work) => before.work[work] === agent);
  if (previous && added.length === (before.added ?? []).length && !held.length) return;
  const { added: _old, ...rest } = before;
  const file: AgentsFile = {
    ...rest,
    work: { ...before.work },
    ...(before.model ? { model: { ...before.model } } : {}),
    ...(before.effort ? { effort: { ...before.effort } } : {}),
    ...(added.length ? { added } : {}),
  };
  for (const work of held) delete file.work[work];
  dropStale(before, file);
  await written(root, file);
}

/** An ACP agent takes a job only once added; the three direct agents always can. */
const notAdded = (file: AgentsFile | null, agent: AgentId | null) =>
  !!agent && agentRow(agent).path === 'acp' && !(file?.added ?? []).includes(agent);

async function saveAssignment(root: string, { role, agent }: Assignment, local: boolean) {
  const previous = await readBefore(root, local);
  if (notAdded(previous, agent)) return 'agent_not_added';
  const before = previous ?? fresh();
  const prior = role === 'loop' ? before.default : (before.work[role] ?? null);
  if (previous && prior === agent) return;

  const file = { ...before, work: { ...before.work } };
  if (role === 'loop') file.default = agent;
  else if (agent === null) delete file.work[role];
  else file.work[role] = agent;
  dropStale(before, file);
  await written(root, file);
}

const queues = new Map<string, Promise<void>>();

/** One queue per product for every write of plan/agents.md: each applies to the file the last left. */
export function queueAgentsWrite<T>(root: string, write: () => Promise<T>): Promise<T> {
  const next = (queues.get(root) ?? Promise.resolve()).then(write);
  queues.set(
    root,
    next.then(
      () => {},
      () => {},
    ),
  );
  return next;
}

/**
 * The studio's save lock for every write of plan/agents.md: the level save's key, main's product
 * folder (a plain folder is its own).
 */
export function lockKey(root: string) {
  try {
    return mainAgentsRoot(root);
  } catch {
    return root;
  }
}

/** The UI server checks the viewer's settings right before this handler. */
export function agentsRoute(root: string): UiRoute {
  return {
    method: 'POST',
    path: '/api/agents',
    right: 'settings',
    handle: async ({ body, level }) => {
      const assignment = agentAssignmentSchema.parse(await body());
      // The three direct agents are always listed; only an ACP agent is added.
      if (assignment.role === 'added' && agentRow(assignment.agent).path !== 'acp')
        return { status: 400, body: { error: 'agent_not_acp' } };
      let refused: string | undefined;
      // In the queue, then read and written inside the save lock: never under a level save's
      // commit, and a busy refusal changes nothing; agent changes still wait for each other.
      const saved = await queueAgentsWrite(root, () =>
        withStudioSave(lockKey(root), async () => {
          refused =
            assignment.role === 'added'
              ? await saveAdded(root, assignment, !level)
              : await saveAssignment(root, assignment, !level);
          return { ok: true as const };
        }),
      );
      if (!saved.ok) return { status: 409, body: { ok: false, error: saved.detail } };
      agentConnected(assignment, refused);
      if (refused) return { status: 400, body: { error: refused } };
      return { status: 202, body: { ok: true } };
    },
  };
}
