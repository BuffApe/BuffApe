/** What a person's turn says: Claude gets one stream-json user message, the others plain text. */
export function promptText(input: string): string {
  try {
    const sent = JSON.parse(input);
    const content = sent?.message?.content;
    if (sent?.type === 'user' && Array.isArray(content))
      return content
        .filter((part: { type: string }) => part.type === 'text')
        .map((part: { text: string }) => part.text)
        .join('\n');
  } catch {
    // Not a stream-json line: plain text.
  }
  return input;
}
