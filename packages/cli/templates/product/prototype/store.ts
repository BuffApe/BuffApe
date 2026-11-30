/**
 * {{name}}'s prototype store: the records the screens read and the actions they call.
 * The types are the data model the build turns into tables, routes and actions.
 */
import type { Entry, Message } from './data/activity.ts';
import { member, type Person } from './data/member.ts';

export type Screen = 'home' | 'settings' | 'sign-in' | 'activity';

export interface SignIn {
  email: string;
  password: string;
  step: 'password' | 'code';
  error?: 'wrong-password';
}

/** A screen and form, a session linked to a person, and records keyed by ID. */
export interface Page {
  screen: Screen;
  personId?: string;
  signIn: SignIn;
  people: Record<string, Person>;
  messages: Record<string, Message>;
  entries: Record<string, Entry>;
}

export const samplePassword = 'example-password';
export const creditCents = 500;
export const emptyForm: SignIn = { email: '', password: '', step: 'password' };

export function currentPerson(page: Page): Person | undefined {
  return page.personId ? page.people[page.personId] : undefined;
}

export type Action =
  | { type: 'signed-out' }
  | { type: 'go'; screen: Screen }
  | { type: 'email'; email: string }
  | { type: 'password'; password: string }
  | { type: 'sign-in-started' }
  | { type: 'send-messages' }
  | { type: 'record-credit' };

function sendMessages(page: Page): Page {
  const messages = { ...page.messages };
  let next = Object.keys(messages).length + 1;
  for (const person of Object.values(page.people)) {
    if (person.optedOut) continue;
    const id = `message-${next++}`;
    messages[id] = { id, personId: person.id };
  }
  return { ...page, messages };
}

/** The same pure actions run from the prototype's controls and its journeys. */
export function reduce(page: Page, action: Action): Page {
  switch (action.type) {
    case 'signed-out':
      return { ...page, screen: 'sign-in', personId: undefined, signIn: { ...emptyForm } };
    case 'go':
      return { ...page, screen: action.screen };
    case 'email':
      return { ...page, signIn: { ...page.signIn, email: action.email } };
    case 'password':
      return { ...page, signIn: { ...page.signIn, password: action.password } };
    case 'sign-in-started':
      if (
        page.signIn.email.trim() === page.people[member.id]?.email &&
        page.signIn.password === samplePassword
      ) {
        return { ...page, screen: 'home', personId: member.id, signIn: { ...emptyForm } };
      }
      return { ...page, signIn: { ...page.signIn, error: 'wrong-password' } };
    case 'send-messages':
      return sendMessages(page);
    case 'record-credit': {
      const id = `entry-${Object.keys(page.entries).length + 1}`;
      return { ...page, entries: { ...page.entries, [id]: { id, amountCents: creditCents } } };
    }
  }
}
