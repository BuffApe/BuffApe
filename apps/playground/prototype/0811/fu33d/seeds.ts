export const states = ['headings', 'table', 'long', 'malicious'] as const;
export type State = (typeof states)[number];
export const seed = (state: State) => ({ state });
