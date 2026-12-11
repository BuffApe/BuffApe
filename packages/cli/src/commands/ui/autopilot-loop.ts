import { approvalHolds } from '@buffcore/contracts/approvals';
import { type AutoChoice, BRAND_DIRECTIONS, type Chat } from '@buffcore/contracts/workbench';
import { agentName } from '../agent-names.ts';
import { approvalRule } from '../approval-rules.ts';
import { defaultMergeTools } from '../change-merge.ts';
import { personHeld, personOnly } from '../prototype/supersede.ts';
import {
  pickVersion,
  readVersions,
  recordVersion,
  VersionRefusal,
  versionSnapshot,
} from '../prototype/versions.ts';
import { brandResolver, hostedVersions, prototypeArtifact } from './approval-artifact.ts';
import { artifactCurrent, authorityFor, hostedApproval, judge } from './approval-authority.ts';
import { aiApprove } from './autopilot-ai-approve.ts';
import { AutoAsk, autoPerson, autoT } from './autopilot-person.ts';
import { readAutoChoices } from './autopilot-records.ts';
import type { TurnPerson } from './chat/person.ts';
import { publishSave } from './host-save.ts';
import { brandApproval, prototypeApproval } from './loop-approve.ts';
import { readPlan } from './plan-files.ts';
import { saveFiles, studioSave } from './save-route.ts';
import { runPrototypeSnapshot } from './server.ts';
import { diagnosticsText } from './snapshot-view.ts';
import { prototypeChange } from './studio-state.ts';

type Step = Exclude<AutoChoice['step'], 'merge'>;
export async function automaticChangeSave(
  root: string,
  change: string,
  chat: Chat,
  person: TurnPerson | undefined,
  allowed: () => boolean,
  signal?: AbortSignal,
) {
  if (!readAutoChoices(root)) throw new AutoAsk(autoT('auto.record'));
  const actor = autoPerson(root, person, 'build');
  return studioSave(
    root,
    { step: 'build', change },
    actor.viewer,
    { chat: chat.id, allowed },
    {
      source: person && {
        ...person,
        signal:
          signal && person.signal
            ? AbortSignal.any([signal, person.signal])
            : (signal ?? person.signal),
      },
    },
  );
}

export async function automaticSave(
  root: string,
  step: Step,
  chat: Chat,
  person: TurnPerson | undefined,
  allowed: () => boolean,
) {
  if (!allowed()) throw new AutoAsk(autoT('auto.failed'));
  const actor = autoPerson(root, person, 'build');
  if (['brief', 'plan', 'journeys', 'structure'].includes(step)) {
    const plan = await readPlan(root);
    if (step === 'structure' && plan.structure?.problem) throw new AutoAsk(plan.structure.problem);
    const known =
      step === 'brief'
        ? plan.brief && Object.values(plan.brief.sections).some((value) => value.trim())
        : step === 'plan'
          ? plan.milestones.length && plan.changes.length
          : step === 'structure'
            ? plan.structure?.rows.length
            : plan.journeys.some((role) => role.names.length);
    if (!known) throw new AutoAsk(autoT('auto.artifact'));
  }
  let result = await studioSave(
    root,
    { step },
    actor.viewer,
    { chat: chat.id, allowed },
    { source: person },
  );
  if (!allowed()) throw new AutoAsk(autoT('auto.failed'));
  if ('fingerprint' in result && typeof result.fingerprint === 'string')
    result = await studioSave(
      root,
      {
        step,
        fingerprint: result.fingerprint,
        ...('preview' in result && saveFiles(result.preview) ? { files: result.preview } : {}),
      },
      actor.viewer,
      {
        chat: chat.id,
        allowed,
      },
      { source: person },
    );
  if (!result.ok) throw new AutoAsk(result.detail);
  return 'commit' in result && typeof result.commit === 'string'
    ? result.commit
    : defaultMergeTools.git(root, ['rev-parse', 'HEAD']);
}

async function approveBrand(
  root: string,
  chat: Chat,
  person: TurnPerson | undefined,
  allowed: () => boolean,
) {
  const actor = autoPerson(root, person, 'approve:brand');
  const context = person && authorityFor(person, chat.agent);
  if (!context && approvalRule(root, 'brand')) throw new AutoAsk(autoT('auto.rule'));
  const plan = await readPlan(root, Boolean(context));
  const direction = BRAND_DIRECTIONS.find((item) => item === plan.theme);
  if (!direction || !allowed()) throw new AutoAsk(autoT('auto.artifact'));
  await automaticSave(root, 'brand', chat, person, allowed);
  if (!allowed()) throw new AutoAsk(autoT('auto.failed'));
  const resolve = context ? await brandResolver(root, direction) : undefined;
  if (!allowed()) throw new AutoAsk(autoT('auto.failed'));
  const result =
    context && resolve
      ? await hostedApproval(context, resolve)
      : await brandApproval(root, direction, actor.by, actor.role, chat.agent, undefined, person);
  if (
    result.status !== 201 ||
    !result.body ||
    !('signatures' in result.body) ||
    (!context && !approvalHolds(result.body, new Date()))
  )
    throw new AutoAsk(
      result.body && 'error' in result.body && typeof result.body.error === 'string'
        ? result.body.error
        : autoT('auto.failed'),
    );
  return { direction };
}

async function snapshotPrototype(
  root: string,
  chat: Chat,
  person: TurnPerson | undefined,
  allowed: () => boolean,
  signal?: AbortSignal,
) {
  await automaticSave(root, 'prototype', chat, person, allowed);
  const source = await defaultMergeTools.git(root, ['rev-parse', 'HEAD']);
  let previous: string | undefined;
  try {
    previous = versionSnapshot(root, source).fingerprints.report;
  } catch {
    /* The first prototype has no committed snapshot yet. */
  }
  const run = await runPrototypeSnapshot(root, signal);
  if (run?.state !== 'passed') {
    const reason = run?.diagnostics ? diagnosticsText(run.diagnostics) : undefined;
    throw new AutoAsk(
      reason && /isn't answering|Start the development servers/.test(reason)
        ? autoT('auto.servers')
        : reason || autoT('auto.snapshot'),
    );
  }
  if (!allowed() || (await defaultMergeTools.git(root, ['rev-parse', 'HEAD'])) !== source)
    throw new AutoAsk(autoT('auto.failed'));
  const commit = await automaticSave(root, 'prototype', chat, person, allowed);
  const current = versionSnapshot(root, commit);
  const snapshotSource = await defaultMergeTools.git(root, [
    'rev-parse',
    '--verify',
    '--end-of-options',
    `${current.report.commit}^{commit}`,
  ]);
  if (
    current.fingerprints.report === previous ||
    snapshotSource !== source ||
    current.report.scene !== undefined ||
    current.report.problems.length
  )
    throw new AutoAsk(autoT('auto.snapshot'));
}

async function recordPrototype(
  root: string,
  change: string,
  chat: Chat,
  person: TurnPerson | undefined,
) {
  // A refusal (an unclean checkout names its files) is the person's reason to read.
  const record = await recordVersion(
    root,
    change,
    autoT('auto.prototypeWhy', { agent: agentName(chat.agent) }),
    new Date(),
    !person?.save,
  ).catch((error) => {
    throw error instanceof VersionRefusal ? new AutoAsk(error.message) : error;
  });
  if (person?.save)
    await publishSave(
      root,
      'prototype-version',
      `prototype/versions/${change}.json`,
      `${JSON.stringify(record, null, 2)}\n`,
      person,
    );
  return record;
}

async function approvePrototype(
  root: string,
  chat: Chat,
  person: TurnPerson | undefined,
  allowed: () => boolean,
  signal?: AbortSignal,
) {
  const actor = autoPerson(root, person, 'approve:prototype');
  const context = person && authorityFor(person, chat.agent);
  if (!context && approvalRule(root, 'prototype')) throw new AutoAsk(autoT('auto.rule'));
  const change = await prototypeChange(root, context);
  if (!change || !allowed()) throw new AutoAsk(autoT('auto.artifact'));
  // Beside a person's approved version, a newer one is a person's to approve: held, unasked,
  // before a snapshot or a recorded version (which would pause coding) is made for nothing.
  const saved = readVersions(root, change);
  const held = context
    ? (await hostedVersions(root, saved, context)).approved
    : saved.approved && approvalHolds(saved.approved.approval, new Date())
      ? saved.approved
      : undefined;
  if (held && personHeld(held.approval)) throw new AutoAsk(personOnly(change, held.version));
  await snapshotPrototype(root, chat, person, allowed, signal);
  const currentChange = await prototypeChange(root, context);
  if (!allowed() || currentChange !== change) throw new AutoAsk(autoT('auto.artifact'));
  const record = await recordPrototype(root, change, chat, person);
  const version = pickVersion(record);
  const screen = versionSnapshot(root, version.commit, version).report.scenes[0]?.key;
  if (!allowed()) throw new AutoAsk(autoT('auto.failed'));
  const decision = await aiApprove(root, change, version, chat, allowed);
  const result = context
    ? await hostedApproval({ ...context, agent: decision.agent, ai: decision.ai }, () =>
        prototypeArtifact(root, change, version.version, true, true),
      )
    : await prototypeApproval(
        root,
        { change: record.change, version: version.version },
        actor.by,
        actor.role,
        decision.agent,
        person,
        decision.ai,
      );
  if (result.status !== 201)
    throw new AutoAsk(
      result.body && 'error' in result.body && typeof result.body.error === 'string'
        ? result.body.error
        : autoT('auto.failed'),
    );
  return { change: record.change, version: version.version, ...(screen ? { screen } : {}) };
}

export async function automaticLoop(
  root: string,
  chat: Chat,
  person: TurnPerson | undefined,
  allowed: () => boolean,
  signal?: AbortSignal,
): Promise<AutoChoice> {
  const step = ['brief', 'plan', 'journeys', 'structure', 'brand', 'prototype'].find(
    (item) => item === chat.page,
  ) as Step | undefined;
  if (!step || !allowed()) throw new AutoAsk(autoT('auto.artifact'));
  const actor = autoPerson(root, person, 'build');
  const detail: Pick<AutoChoice, 'direction' | 'change' | 'version' | 'screen'> =
    step === 'brand'
      ? await approveBrand(root, chat, person, allowed)
      : step === 'prototype'
        ? await approvePrototype(root, chat, person, allowed, signal)
        : {};
  if (!allowed()) throw new AutoAsk(autoT('auto.failed'));
  const commit = await automaticSave(root, step, chat, person, allowed);
  const context = person && authorityFor(person, chat.agent);
  if (context && (step === 'brand' || step === 'prototype')) {
    const resolve =
      step === 'brand'
        ? await brandResolver(root, detail.direction)
        : () => prototypeArtifact(root, detail.change ?? '', detail.version ?? 0, true);
    const artifact = resolve();
    const held =
      step === 'prototype'
        ? (await hostedVersions(root, readVersions(root, detail.change ?? ''), context)).approved
            ?.version === detail.version
        : await judge(context, resolve, 'check', root).then(
            (answer) => answer.allowed && answer.approval !== null,
          );
    if (!held || !artifactCurrent(artifact, resolve) || !allowed())
      throw new AutoAsk(autoT('auto.failed'));
  }
  return { step, agent: chat.agent, by: actor.by, at: new Date().toISOString(), commit, ...detail };
}
