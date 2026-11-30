import type { AssistantAsk, AssistantRead } from '@buffcore/contracts/automation';
import { findPeople } from '@buffcore/modules/identity';
import type { TestApp } from '@buffcore/server/testing';
import { exampleBody, RESPONDENTS } from '../modules/intake/example.ts';
import { CAMPAIGN } from '../modules/intake/send.ts';

export const campaignMail = (t: TestApp) => t.app.outbox.filter((m) => m.template === CAMPAIGN);
const same = (a: readonly string[], b: readonly string[]) =>
  JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

function readChecks(reads: AssistantRead[]) {
  return {
    readAnswers: reads.some((r) => r.actionKey === 'intake.list_answers' && r.state === 'done'),
    readProduct: reads.some(
      (r) =>
        r.actionKey === 'connect.describe_product' &&
        r.state === 'done' &&
        (r.discovery as { channels?: { key: string; consent: string }[] })?.channels?.some(
          (c) => c.key === 'email' && c.consent === 'intake_email',
        ),
    ),
    readConsent: RESPONDENTS.filter((r) => r.frequency === 'weekly').every((person) =>
      reads.some(
        (r) =>
          r.actionKey === 'connect.list_reachable' &&
          r.state === 'done' &&
          (r.input.params as { userId?: string })?.userId === person.userId &&
          same((r.discovery as { channels: string[] }).channels, person.agreed ? ['email'] : []),
      ),
    ),
  };
}

/** These are also the live script's outcome checks; no generated claim counts as evidence. */
export async function founderOutcome(t: TestApp, ask: AssistantAsk, beforeApproval: number) {
  const expectedIds = exampleBody().recipients;
  const people = await findPeople(t.app.orm.em.fork(), expectedIds);
  const mail = campaignMail(t);
  const step = ask.plan?.steps[0];
  const audit = await t.app.orm.em
    .fork()
    .execute<{ action: string; detail: Record<string, unknown> }[]>(
      'select action, detail from audit_log where action in (?, ?)',
      ['intake.email_members', 'assistant.plan_step'],
    );
  const checks = {
    ...readChecks(ask.answer?.reads ?? []),
    oneStep: ask.plan?.steps.length === 1 && step?.actionKey === 'intake.email_members',
    selected: same((step?.input.body as { recipients?: string[] })?.recipients ?? [], expectedIds),
    approvedOnce: ask.plan?.approval?.signatures.length === 1,
    done: ask.plan?.stage === 'done' && step?.state === 'done',
    waited: beforeApproval === 0,
    exactlyReached: same(
      mail.map((m) => m.to),
      people.map((p) => p.email),
    ),
    actionAudit: audit.some(
      (a) => a.action === 'intake.email_members' && a.detail.approval === ask.plan?.approvalId,
    ),
    stepAudit:
      audit.filter(
        (a) => a.action === 'assistant.plan_step' && a.detail.approval === ask.plan?.approvalId,
      ).length === 1,
  };
  return { passed: Object.values(checks).every(Boolean), checks, reached: mail.map((m) => m.to) };
}
