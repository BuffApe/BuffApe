import { describe, expect, it } from 'vitest';
import { closeReport, listReports, REPLY_TEXT_MAX, replyToReport } from './inbox.ts';
import { REPORT_TEXT_MAX, sendReport } from './reports.ts';

describe('report a problem', () => {
  const ok = { category: 'problem', text: 'The timer kept going.' };

  it('takes a category key, trimmed text up to the limit without NUL, and a ref that is an ID', () => {
    expect(sendReport.body.parse({ ...ok, text: '  The timer kept going.\n' })).toEqual(ok);
    expect(sendReport.body.parse({ ...ok, ref: 'session:01a1-b2_c' })).toEqual({
      ...ok,
      ref: 'session:01a1-b2_c',
    });
    expect(sendReport.body.safeParse({ ...ok, text: 'x'.repeat(REPORT_TEXT_MAX) }).success).toBe(
      true,
    );
    for (const body of [
      { ...ok, text: 'x'.repeat(REPORT_TEXT_MAX + 1) },
      { ...ok, text: ' \n ' },
      { ...ok, text: 'A NUL \u0000 here' },
      { ...ok, category: 'Problem' },
      { ...ok, category: 'a-problem' },
      { ...ok, ref: 'my session with Ms Quill' },
      { ...ok, ref: 'session:' },
      { text: ok.text },
    ]) {
      expect(sendReport.body.safeParse(body).success, JSON.stringify(body)).toBe(false);
    }
  });

  it('is sent from the app, a device too; the Owner lists and closes, with a note', () => {
    expect(sendReport.actors).toEqual(['device', 'profile']);
    expect(sendReport).not.toHaveProperty('roles');
    for (const r of [listReports, closeReport]) expect(r.roles).toEqual(['owner']);
    expect(closeReport).toMatchObject({
      name: 'close_report',
      action: { risk: 'high', alwaysHuman: true },
      carries: ['content'],
    });
    expect(closeReport.body.safeParse({ note: '  ' }).success).toBe(false);
    expect(listReports.query.parse({})).toMatchObject({ order: 'oldest', limit: 25 });
  });

  it('is replied to by the Owner with trimmed text up to the limit, offered as a high-risk action carrying nothing', () => {
    expect(replyToReport).toMatchObject({
      roles: ['owner'],
      name: 'reply_to_report',
      action: { risk: 'high' },
      mcp: true,
    });
    expect(replyToReport).not.toHaveProperty('carries');
    expect(replyToReport.body.parse({ text: '  Hola.\n' })).toEqual({ text: 'Hola.' });
    for (const text of [' ', 'x'.repeat(REPLY_TEXT_MAX + 1), 'A NUL \u0000 here']) {
      expect(replyToReport.body.safeParse({ text }).success, text).toBe(false);
    }
  });
});
