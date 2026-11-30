import type { NotificationKindDef } from '@buffcore/server';

export const CAMPAIGN = 'intake.campaign';
type Copy = { subject: string; message: string };

const email = {
  key: CAMPAIGN,
  // The operator's authored copy, not interface strings. React escapes the body as text.
  subject: (props: Copy) => props.subject,
  Body: ({ message }: Copy) => message,
};

export const campaign: NotificationKindDef = {
  description: 'An operator-approved email campaign to consenting intake respondents.',
  label: 'intake.campaign.label',
  to: ['member'],
  channels: ['email'],
  email,
};
