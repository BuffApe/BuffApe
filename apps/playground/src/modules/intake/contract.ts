import { cursorQuery, page, route, zId } from '@buffcore/contracts';
import { z } from 'zod';

export const Frequency = z.enum(['weekly', 'monthly', 'rarely']);
export const Answer = z.object({
  id: zId,
  accountId: zId,
  userId: zId,
  frequency: Frequency,
  intakeMemberName: z.string(),
  intakeMemberAddress: z.email(),
});
export const listAnswers = route({
  method: 'GET',
  path: '/v1/admin/intake/answers',
  name: 'list_answers',
  roles: ['support'],
  query: cursorQuery.extend({ frequency: Frequency.optional() }),
  response: page(Answer).extend({ question: z.string() }),
  mcp: true,
  carries: ['contact'],
  audit: 'sensitive-read',
  description:
    'Read the playground intake form: How often would you order? Filter frequency by weekly, monthly or rarely; paginate with cursor and limit. Returns member IDs, account IDs and current contact details. Check connect.list_reachable for each member before proposing email.',
});
export const emailMembers = route({
  method: 'POST',
  path: '/v1/admin/intake/email',
  name: 'email_members',
  roles: ['owner'],
  body: z.object({
    recipients: z.array(zId).min(1).max(100),
    subject: z.string().trim().min(1).max(200),
    message: z.string().trim().min(1).max(4000),
  }),
  response: z.object({ reached: z.array(zId) }),
  mcp: true,
  carries: ['contact'],
  action: { risk: 'high' },
  description:
    'Email a list of intake respondents by member ID using subject and message. Only current members who personally agreed to the email channel are eligible; preferences still apply. Machines and agents ask first. Read the form answers and discovery consent before drafting a campaign.',
});
