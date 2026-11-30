import { describe, expect, it } from 'vitest';
import { approveDraft, Draft, DraftRow, rejectDraft } from './automation.ts';
import { approveCall, decisionNoteSchema, rejectCall } from './rules.ts';

describe('optional decision notes', () => {
  it.each([undefined, '', ' \n\t '])('treats %j as absent', (value) => {
    expect(decisionNoteSchema.parse(value)).toBeUndefined();
  });

  it('trims, permits plain text and bounds the trimmed text', () => {
    expect(decisionNoteSchema.parse('  <b>Why</b> **now**  ')).toBe('<b>Why</b> **now**');
    expect(decisionNoteSchema.parse(` ${'x'.repeat(1000)} `)).toHaveLength(1000);
    for (const value of ['x'.repeat(1001), 1, null, {}, []]) {
      expect(decisionNoteSchema.safeParse(value).success).toBe(false);
    }
  });

  it.each([approveCall, approveDraft])(
    '$name keeps edited body separate and old no-note calls',
    (r) => {
      expect(r.body.parse({})).toEqual({});
      expect(r.body.parse({ body: { text: 'Edited' } })).toEqual({ body: { text: 'Edited' } });
      expect(r.body.parse({ decisionNote: ' Why ', body: { text: 'Edited' } })).toEqual({
        decisionNote: 'Why',
        body: { text: 'Edited' },
      });
    },
  );

  it.each([rejectCall, rejectDraft])(
    '$name defaults the body and accepts an optional note',
    (r) => {
      expect(r.body.parse(undefined)).toEqual({});
      expect(r.body.parse({})).toEqual({});
      expect(r.body.parse({ decisionNote: ' Why ' })).toEqual({ decisionNote: 'Why' });
      expect(r.body.safeParse(null).success).toBe(false);
    },
  );

  it('exposes notes only on opened Draft, never DraftRow', () => {
    expect(Draft.shape.decisionNote.parse('Why')).toBe('Why');
    expect(Draft.shape.decisionNote.safeParse('x'.repeat(1001)).success).toBe(false);
    expect(DraftRow.shape).not.toHaveProperty('decisionNote');
  });
});
