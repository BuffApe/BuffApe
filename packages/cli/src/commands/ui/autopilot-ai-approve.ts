// Autopilot's prototype approval (S4): never the building agent's own choice. When the report's
// conditions hold (ai-approval.ts), the loop runs the studio's critique as a fresh turn for that
// report, judges its text (the commit, no P0), then a fresh approver turn decides (approver.ts);
// anything else leaves the version waiting for a person, with the reason. Only Autopilot's loop calls this: at You
// drive, Review and Lead a person approves, and releases, deploys and money are never AI approvals.
import type { PrototypeVersion } from '@buffcore/contracts/approvals';
import type { Chat } from '@buffcore/contracts/workbench';
import { agentName } from '../agent-names.ts';
import { critiqueBlock, reportBlock } from '../prototype/ai-approval.ts';
import {
  APPROVER_SECONDS,
  type Approver,
  CRITIC_SECONDS,
  type Critic,
  cliApprover,
  cliCritic,
} from '../prototype/approver.ts';
import { versionSnapshot } from '../prototype/versions.ts';
import { hostGitBytes } from '../safe-git.ts';
import { AutoAsk, autoT } from './autopilot-person.ts';

/** What an AI approval records beside its signature: the approver's agent, model and reason. */
export interface AiDecision {
  agent: string;
  ai: { model?: string; reason: string };
}

const DIFF_CHARS = 40_000;

function versionDiff(root: string, commit: string): string {
  try {
    const text = hostGitBytes(root, ['show', '--no-color', '--no-ext-diff', '--format=', commit]);
    const diff = text.toString();
    return diff.length > DIFF_CHARS ? `${diff.slice(0, DIFF_CHARS)}\n[diff cut]` : diff;
  } catch {
    return '';
  }
}

/** The two fresh turns: the studio's critique for this report, then the approver. */
export interface AiTurns {
  critic?: Critic;
  approver?: Approver;
}

const waiting = (result: { state: string; agent?: string; file?: string }, seconds: number) =>
  new AutoAsk(
    autoT(`auto.ai.${result.state}` as 'auto.ai.failed', {
      agent: agentName(result.agent ?? ''),
      seconds,
      file: result.file ?? '',
    }),
  );

/** Approve by AI or throw the person's reason (AutoAsk); `chat` is the turn that built the change. */
export async function aiApprove(
  root: string,
  change: string,
  version: PrototypeVersion,
  chat: Pick<Chat, 'session'>,
  allowed: () => boolean = () => true,
  turns: AiTurns = {},
): Promise<AiDecision> {
  const { snapshot, report } = versionSnapshot(root, version.commit, version);
  const block = reportBlock(report);
  if (block) throw new AutoAsk(autoT(`auto.ai.${block}`));
  const folder = `prototype/snapshots/${snapshot}`;
  // The critique is the studio's own fresh turn for this report, run here; a design/critique.md
  // the building agent wrote is never read.
  const critic = turns.critic ?? cliCritic(root);
  const critique = await critic(folder).catch(() => ({ state: 'failed' as const }));
  if (critique.state !== 'done')
    throw critique.state === 'agent' || critique.state === 'codex-sandbox'
      ? waiting(critique, CRITIC_SECONDS)
      : new AutoAsk(
          autoT('auto.ai.critic', {
            why: autoT(`auto.ai.why.${critique.state}`, {
              file: 'file' in critique ? (critique.file ?? '') : '',
            }),
          }),
        );
  if (!allowed()) throw new AutoAsk(autoT('auto.failed'));
  const unfit = critiqueBlock(report, critique.text);
  if (unfit) throw new AutoAsk(autoT(`auto.ai.${unfit}`));
  const approver = turns.approver ?? cliApprover(root);
  const result = await approver({
    change,
    version: version.version,
    report: folder,
    diff: versionDiff(root, version.commit),
    critique: critique.text,
  }).catch(() => ({ state: 'failed' as const }));
  if (result.state !== 'done') throw waiting(result, APPROVER_SECONDS);
  // The turn may take minutes: the person may have taken the loop back meanwhile.
  if (!allowed()) throw new AutoAsk(autoT('auto.failed'));
  // A fresh session, never the one that built the change.
  if (!result.session || result.session === chat.session)
    throw new AutoAsk(autoT('auto.ai.builder'));
  if (result.decision !== 'approve')
    throw new AutoAsk(autoT('auto.ai.declined', { reason: result.reason }));
  return {
    agent: result.agent,
    ai: { ...(result.model ? { model: result.model } : {}), reason: result.reason },
  };
}
