// The sheet that picks an action's dial, each level saying what it does; then the change asks
// first (`useDialConfirms`), saying what changes and how to undo it.
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../components/Button.tsx';
import { Choice } from '../../components/Choice.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { captionText } from '../../components/styles.ts';
import type { ConfirmWords } from '../content/confirms.ts';
import { RiskBadges } from './DialsView.tsx';
import { DIALS, type Dial, type DialRow } from './types.ts';

export interface DialSheetProps {
  row: DialRow;
  /** The level picked so far. */
  value: Dial;
  onValue: (dial: Dial) => void;
  onSave: () => void;
  onClose: () => void;
}

export function DialSheet({ row, value, onValue, onSave, onClose }: DialSheetProps) {
  const t = useT();
  return (
    <Sheet
      title={t('admin.automation.sheet.title', { action: row.action })}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('admin.common.cancel')}
          </Button>
          <Button onClick={onSave} disabled={value === row.dial}>
            {t('admin.automation.sheet.save')}
          </Button>
        </>
      }
    >
      <RiskBadges row={row} />
      <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
        {t(`admin.automation.sheet.default.${row.risk}`)}
      </span>
      <Choice
        label={t('admin.automation.cols.dial')}
        value={value}
        options={DIALS.map((d) => ({
          value: d,
          label: t(`admin.automation.dial.${d}`),
          help: t(`admin.automation.dialHelp.${d}`),
        }))}
        onChange={onValue}
      />
    </Sheet>
  );
}

/** What changing a dial asks first: from what to what, what callers meet, and the undo. */
export function useDialConfirms() {
  const t = useT();
  return {
    change: (row: DialRow, to: Dial): ConfirmWords => {
      const name = (d: Dial) => t(`admin.automation.dial.${d}`);
      return {
        title: t('admin.automation.confirm.title', { action: row.action }),
        changes: [
          t('admin.automation.confirm.fromTo', { from: name(row.dial), to: name(to) }),
          t(`admin.automation.confirm.then.${to}`),
          t('admin.automation.confirm.waiting'),
          t('admin.automation.confirm.console'),
        ],
        undo: t('admin.automation.confirm.undo', { from: name(row.dial) }),
        ok: t('admin.automation.confirm.ok', { to: name(to) }),
        done: t('admin.automation.confirm.done', { action: row.action, to: name(to) }),
      };
    },
  };
}
