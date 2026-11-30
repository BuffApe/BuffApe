import { ApiCallError } from '@buffcore/sdk';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderIn } from '../test/helpers.tsx';
import { ConfirmDialog, useConfirm } from './ConfirmDialog.tsx';
import { useDescribeError } from './states.tsx';

describe('ConfirmDialog', () => {
  it('states what changes, the undo, and that it is recorded', () => {
    const onOk = vi.fn();
    const onCancel = vi.fn();
    renderIn(
      <ConfirmDialog
        title="Disable Mia"
        changes={['Mia loses access at once.', 'Their roles are kept.']}
        undo="Enable the operator."
        ok="Disable"
        danger
        onOk={onOk}
        onCancel={onCancel}
      />,
    );
    const dialog = screen.getByRole('dialog', { name: 'Disable Mia' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(screen.getByText('What will change')).toBeTruthy();
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Mia loses access at once.',
      'Their roles are kept.',
    ]);
    expect(dialog.textContent).toContain('Undo: Enable the operator.');
    expect(dialog.textContent).toContain('Recorded in the audit log.');
    // Danger styling for destructive actions.
    expect(screen.getByRole('button', { name: 'Disable' }).style.color).toBe('var(--error-ink)');
    fireEvent.click(screen.getByRole('button', { name: 'Disable' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onOk).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it('while busy, it can’t be cancelled; an error stays in the dialog', () => {
    const onCancel = vi.fn();
    renderIn(
      <ConfirmDialog
        title="Resolve this error"
        changes={['Status changes.']}
        ok="Resolve"
        busy
        error="Something went wrong on our side."
        onOk={() => undefined}
        onCancel={onCancel}
      />,
    );
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'Resolve' }).getAttribute('aria-busy')).toBe('true');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('Something went wrong');
  });

  it('without `recorded`, it says nothing about the audit log', () => {
    renderIn(
      <ConfirmDialog
        title="T"
        changes={['x']}
        recorded={false}
        ok="OK"
        onOk={() => undefined}
        onCancel={() => undefined}
      />,
    );
    expect(screen.queryByText('Recorded in the audit log.')).toBeNull();
  });
});

function Harness({ run }: { run: () => Promise<unknown> }) {
  const describe = useDescribeError();
  const confirm = useConfirm(describe);
  return (
    <>
      <button
        type="button"
        onClick={() =>
          confirm.ask({
            title: 'Add Mia',
            changes: ['Mia becomes an operator.'],
            ok: 'Add',
            done: 'Operator added.',
            run,
          })
        }
      >
        Start
      </button>
      {confirm.notice}
      {confirm.dialog}
    </>
  );
}

describe('useConfirm', () => {
  it('runs the write after OK, closes, and says it worked', async () => {
    const run = vi.fn(async () => ({ ok: true }));
    renderIn(<Harness run={run} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(run).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('Operator added.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('keeps the dialog open with the reason when the write fails', async () => {
    const run = vi.fn(async () => {
      throw new ApiCallError(400, {
        code: 'validation_failed',
        messageKey: 'core.errors.validationFailed',
      });
    });
    renderIn(<Harness run={run} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Some details need fixing.');
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText('Operator added.')).toBeNull();
  });
});
