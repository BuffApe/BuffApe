// How the playground's `tip` content kind shows in the console (set review, Content): its text.
// A product names each content kind its modules publish, and gives it a renderer when the JSON
// the console shows by default is not enough: `createAdmin({ contentKinds: { tip: { label, Render } } })`.
export function TipView({ content }: { content: unknown }) {
  const text = (content as { text?: unknown } | null)?.text;
  return (
    <p style={{ margin: 0, overflowWrap: 'anywhere' }}>{typeof text === 'string' ? text : ''}</p>
  );
}
