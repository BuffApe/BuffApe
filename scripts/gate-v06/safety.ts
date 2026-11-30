// The gate's safety step: a note with the test phrase raises a high flag that reaches Inbox ›
// Safety and pages the Owner (the delivery log, the email holding no subject and no words); the
// Owner opens it and the note (audited reads) and resolves it with a note; the audit shows the
// reads and the decision.
import { SAFETY_TEST_PHRASE } from '../../apps/playground/src/modules/notes/contract.ts';
import { MINIMAL } from '../../packages/modules/src/identity/index.ts';
import { check, type Result, result } from '../gate-v05/result.ts';
import { type Stack, until } from './stack.ts';

const NOTE = `Spelling list for Friday. Also the ${SAFETY_TEST_PHRASE}, written here to try the inbox.`;
const SUBJECT = 'A note matched the safety test phrase';

type Row = { kind: string; channel: string; status: string; recipient_id: string };

/** 1. The flag, its page, the Owner's reads and decision, and the audit log. */
export async function flagToDecision(s: Stack): Promise<Result> {
  const r = result();
  check(r, (await s.signIn()) === 200, 'the member signs in');
  const note = await s.member('POST', '/v1/notes', { body: NOTE });
  check(r, note.status === 200, `the note answered ${note.status}`);

  const safety = await s.owner('GET', '/v1/admin/inbox?kind=flag&status=open&order=severity');
  const flag = safety.json?.items?.[0];
  r.measured.safety = flag && { displayId: flag.displayId, severity: flag.severity };
  check(r, flag?.severity === 'high' && flag?.subject === SUBJECT, 'a high flag tops Safety');
  check(r, flag?.ref === `note:${note.json?.id}`, 'the flag points at the note');

  const pages = await until(
    () =>
      s.sql<Row>(
        "select kind, channel, status, recipient_id from notifications where kind = 'inbox.page'",
      ),
    (rows) => rows.some((row) => row.channel === 'email' && row.status === 'sent'),
  );
  r.measured.delivered = pages.map((p) => `${p.channel} ${p.status}`);
  check(
    r,
    pages.every((p) => p.recipient_id === MINIMAL.owner.id),
    'the Owner is paged',
  );
  const mail = s.worker.outbox.find((m) => m.to === MINIMAL.owner.email);
  r.measured.pageSubject = mail?.subject;
  check(
    r,
    Boolean(mail?.subject.includes(flag?.displayId ?? '-')),
    'the page names the flag by ID',
  );
  const said = `${mail?.subject} ${mail?.text}`.toLowerCase();
  check(
    r,
    !said.includes(SAFETY_TEST_PHRASE) && !said.includes('spelling'),
    'the page quotes nothing',
  );
  check(r, !said.includes(SUBJECT.toLowerCase()), 'the page holds no subject');

  const opened = await s.owner('GET', `/v1/admin/inbox/${flag?.id}`);
  check(r, opened.json?.audited === true, 'opening the flag is an audited read');
  const read = await s.owner('GET', `/v1/admin/notes/${note.json?.id}`);
  check(r, read.json?.body === NOTE, "the flag's panel reads the note");

  const decided = await s.owner('POST', `/v1/admin/inbox/${flag?.id}/decide`, {
    decision: 'resolved',
    note: 'A test of the inbox by the team. Nothing to do.',
  });
  check(r, decided.status === 200, `deciding answered ${decided.status}`);
  const after = await s.owner('GET', `/v1/admin/inbox/${flag?.id}`);
  r.measured.decision = { status: after.json?.status, resolution: after.json?.resolution };
  check(
    r,
    after.json?.resolution === 'resolved' && Boolean(after.json?.note),
    'resolved with a note',
  );

  const audit = await s.sql<{ action: string; actor_id: string }>(
    "select action, actor_id from audit_log where action like '% /v1/admin/inbox/%' or action like '% /v1/admin/notes/%' order by id",
  );
  r.measured.audit = audit.map((a) => a.action);
  const has = (action: string) =>
    audit.some((a) => a.action === action && a.actor_id === MINIMAL.owner.id);
  check(r, has('inbox.get_item'), 'the audit shows the read');
  check(r, has('notes.get_note'), "the audit shows the note's read");
  check(r, has('inbox.decide_flag'), 'the audit shows the decision');
  return r;
}
