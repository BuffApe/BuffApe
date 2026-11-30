// Operations › Failed jobs and the audit log's requester wired to their routes (E5), answers checked
// against the routes' schemas: running a job again or dropping it, each asked first and sent only
// on a yes; an approved call's audit row naming who asked and who approved, never by ID.
import { listAudit } from '@buffcore/contracts/audit';
import { dropDeadJob, listDeadJobs, retryDeadJob } from '@buffcore/contracts/ops';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { owner } from '../../test/helpers.tsx';
import { operators } from '../../test/inbox.tsx';
import { startConsole } from '../../test/people.tsx';
import { AT, answer, key, paged } from '../../test/queue.tsx';

const job = {
  id: '01928c6e-0000-7000-8000-000000000e01',
  name: 'notes.export',
  attempts: 5,
  lastError: 'the export failed',
  failedAt: AT,
};
const dialog = () => screen.getByRole('dialog');

describe('Operations › Failed jobs', () => {
  it('runs a job again after asking, and drops one after asking', async () => {
    const retry = key(retryDeadJob, { jobId: job.id });
    const drop = key(dropDeadJob, { jobId: job.id });
    const api = startConsole(
      {
        [key(listDeadJobs)]: () => answer(listDeadJobs, { items: [job] }),
        [retry]: () => answer(retryDeadJob, job),
        [drop]: () => answer(dropDeadJob, job),
      },
      '/operations/jobs',
    );
    expect(await screen.findByText('the export failed')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Run notes.export again' }));
    expect(api.calls.some((c) => c.key === retry)).toBe(false);
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Run again' }));
    await waitFor(() => expect(api.calls.filter((c) => c.key === retry)).toHaveLength(1));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Drop notes.export' }));
    expect(within(dialog()).getByText(/can’t be undone/)).toBeTruthy();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Drop' }));
    await waitFor(() => expect(api.calls.filter((c) => c.key === drop)).toHaveLength(1));
  });

  it('says none failed', async () => {
    startConsole(
      { [key(listDeadJobs)]: () => answer(listDeadJobs, { items: [] }) },
      '/operations/jobs',
    );
    expect(await screen.findByText(/No job has failed/)).toBeTruthy();
  });
});

describe('Admin › Audit log', () => {
  it('names who asked and who approved on an approved call', async () => {
    const row = {
      id: '01928c6e-0000-7000-8000-000000000a71',
      at: AT,
      actorKind: 'agent',
      actorId: 'support.draft_reply',
      via: null,
      action: 'inbox.reply_to_report',
      objectType: 'item',
      objectId: null,
      screen: null,
      result: 'ok' as const,
      approvedBy: owner.user.id,
    };
    startConsole({ ...operators, [key(listAudit)]: () => paged(listAudit, [row]) }, '/admin/audit');
    expect(await screen.findByText('Asked by support.draft_reply')).toBeTruthy();
    expect(await screen.findByText('Approved by Olivia Owner')).toBeTruthy();
    expect(document.body.textContent).not.toContain(owner.user.id);
  });
});
