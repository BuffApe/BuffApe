export interface Person {
  id: string;
  name: string;
  email: string;
  optedOut: boolean;
}

/** Synthetic people, including the member who can sign in. */
export const member: Person = {
  id: '01928c6e-7000-7000-8000-000000000001',
  name: 'Mia Chen',
  email: 'mia@example.com',
  optedOut: false,
};

// `ape prototype data` links the message's personId to this list.
export const person: readonly Person[] = [
  member,
  {
    id: '01928c6e-7000-7000-8000-000000000002',
    name: 'Alex Rivera',
    email: 'alex@example.com',
    optedOut: true,
  },
];
