import { z } from 'zod';
import { zId } from '../common.ts';
import { route } from '../route.ts';

/**
 * Failed jobs (the dead-letter list, the `ops` module): jobs that failed their last try and wait
 * for a person, who runs one again or drops it. `ape jobs` does the same from the command line.
 * Not offered to machines (CONNECT.md): an API key or an MCP client is refused.
 */
export const DeadJobRow = z.object({
  id: zId,
  /** The job's name, `<package>.<name>`. */
  name: z.string(),
  /** How many times it ran. */
  attempts: z.number().int(),
  /** Why its last try failed, scrubbed of contact details and secrets. */
  lastError: z.string().nullable(),
  failedAt: z.iso.datetime(),
});
export type DeadJobRow = z.infer<typeof DeadJobRow>;

export const listDeadJobs = route({
  method: 'GET',
  path: '/v1/admin/ops/jobs',
  response: z.object({ items: z.array(DeadJobRow) }),
  roles: ['owner'],
  name: 'list_dead_jobs',
  description:
    'Jobs that failed after their retries, the most recent failure first. Each is dropped 30 days after its last try.',
  closedBecause: "An operator's console action",
});

const jobParams = z.object({ jobId: zId });

export const retryDeadJob = route({
  method: 'POST',
  path: '/v1/admin/ops/jobs/:jobId/retry',
  params: jobParams,
  response: DeadJobRow,
  roles: ['owner'],
  name: 'retry_dead_job',
  action: { risk: 'low' },
  description:
    'Run a failed job again, now, with its tries counted afresh. Refused while the same job waits already: drop this one instead.',
  closedBecause: "An operator's console action",
});

export const dropDeadJob = route({
  method: 'POST',
  path: '/v1/admin/ops/jobs/:jobId/drop',
  params: jobParams,
  response: DeadJobRow,
  roles: ['owner'],
  name: 'drop_dead_job',
  action: { risk: 'high' },
  description: 'Drop a failed job: it never runs. This cannot be undone.',
  closedBecause: "An operator's console action",
});
