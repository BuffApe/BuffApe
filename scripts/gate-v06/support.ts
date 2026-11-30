// The gate's support step: a member who reads Spanish reports a problem; the worker drafts the
// reply from the support playbook (the fixture), which waits in AI drafts; the Owner edits and
// sends it; the member's email is in Spanish with the edited words, the report is closed, and the
// approval is in the audit log.
import { REPLY } from '../../apps/playground/src/fixtures.ts';
import { MINIMAL } from '../../packages/modules/src/identity/index.ts';
import { check, type Result, result } from '../gate-v05/result.ts';
import { type Stack, until } from './stack.ts';

const REPORT = 'La página de mis notas se quedó en blanco después de guardar una.';
const EDITED = `${REPLY.es.split('\n\n')[0]}\n\nGracias por avisarnos. Ya lo arreglamos: vuelve a abrir la aplicación.\n\nEl equipo`;

/** 2. "Report a problem", its drafted reply, edited and sent in the member's language. */
export async function reportToReply(s: Stack): Promise<Result> {
  const r = result();
  const es = { 'accept-language': 'es' };
  check(r, (await s.signIn()) === 200, 'the member signs in');
  const spanish = await s.member('PATCH', '/v1/me', { locale: 'es' });
  check(r, spanish.status === 200, `the member reads Spanish (${spanish.status})`);
  const categories = await s.member('GET', '/v1/reports/categories');
  r.measured.categories = categories.json?.categories;
  const sent = await s.member('POST', '/v1/reports', { category: 'problem', text: REPORT }, es);
  check(r, sent.status === 200, `the report answered ${sent.status}`);
  const [kept] = await s.sql<{ locale: string }>(
    'select locale from problem_reports where id = ?',
    [sent.json?.id],
  );
  r.measured.reportLocale = kept?.locale;

  const drafts = await until(
    async () => (await s.owner('GET', '/v1/admin/automation/drafts')).json?.items ?? [],
    (items: { action: string }[]) => items.some((d) => d.action === 'inbox.reply_to_report'),
  );
  const row = drafts.find((d: { action: string }) => d.action === 'inbox.reply_to_report');
  const draft = (await s.owner('GET', `/v1/admin/automation/drafts/${row.id}`)).json;
  r.measured.draft = {
    displayId: draft?.displayId,
    dial: draft?.dial,
    rule: draft?.rule?.playbook,
    text: draft?.input?.body?.text,
  };
  check(r, draft?.dial === 'draft', 'the reply waits under the Draft dial');
  check(r, draft?.input?.body?.text === REPLY.es, "it is the fixture's reply, in Spanish");
  check(r, draft?.rule?.playbook === 'Support', 'it cites the support playbook');

  const approved = await s.owner('POST', `/v1/admin/automation/drafts/${row.id}/approve`, {
    body: { text: EDITED },
  });
  r.measured.resolution = approved.json?.resolution;
  check(r, approved.json?.resolution === 'edited', 'the Owner edits and sends it');

  const mail = await until(
    async () =>
      [...s.t.app.outbox, ...s.worker.outbox].find(
        (m) => m.to === MINIMAL.member.email && m.text.includes('Ya lo arreglamos'),
      ),
    (m) => Boolean(m),
  );
  r.measured.email = { subject: mail?.subject };
  check(r, Boolean(mail?.subject.startsWith('Respuesta')), 'the email is in Spanish');
  check(r, !mail?.text.includes(REPORT), "the email doesn't quote the report");

  const report = await s.owner('GET', `/v1/admin/inbox/${draft?.input?.params?.itemId}`);
  r.measured.report = { status: report.json?.status, resolution: report.json?.resolution };
  check(r, report.json?.resolution === 'replied', 'the report is closed as replied');
  const [audit] = await s.sql<{ actor_id: string; result: string }>(
    "select actor_id, result from audit_log where action = 'automation.approve_draft' and object_id = ?",
    [row.id],
  );
  check(
    r,
    audit?.actor_id === MINIMAL.owner.id && audit.result === 'ok',
    'the approval is audited',
  );
  return r;
}
