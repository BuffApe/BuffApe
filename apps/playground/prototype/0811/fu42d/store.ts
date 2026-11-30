export type Store = { screen: 'warning' | 'review' };
export type Action = 'review' | 'back';
export const files = [
  'design/brand/reusable-identity-and-voice-guidelines-for-the-first-founder-review.md',
  'design/components/brand-foundations/extended-semantic-token-reference-and-usage-notes.ts',
  'design/brand/direccion-de-marca-y-pautas-reutilizables-para-la-primera-revision.md',
] as const;
export const act = (_store: Store, action: Action): Store => ({
  screen: action === 'review' ? 'review' : 'warning',
});
