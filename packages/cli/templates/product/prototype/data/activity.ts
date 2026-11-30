import { member } from './member.ts';

export interface Message {
  id: string;
  personId: string;
}

export interface Entry {
  id: string;
  amountCents: number;
}

export const messages: readonly Message[] = [{ id: 'message-1', personId: member.id }];
export const entries: readonly Entry[] = [
  { id: 'entry-1', amountCents: 2000 },
  { id: 'entry-2', amountCents: -750 },
];
