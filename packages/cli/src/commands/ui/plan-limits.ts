/** Bounds only: all Markdown interpretation belongs to the existing plan readers. */
export const savedBudget = 64 * 1024;
export interface SavedRead<T> {
  value: T;
  truncated: boolean;
}

export function clipText(text: string, limit = 4000): SavedRead<string> {
  let end = Math.min(limit, text.length);
  const last = text.charCodeAt(end - 1);
  if (end < text.length && last >= 0xd800 && last <= 0xdbff) end--;
  return { value: text.slice(0, end), truncated: end < text.length };
}

export function appendText(first = '', next = ''): SavedRead<string> {
  return clipText(first && next ? `${first} ${next}` : first || next);
}

export function appendLines(first: string[] = [], next: string[] = []): SavedRead<string[]> {
  if (!next.length) return { value: first, truncated: false };
  const remaining = Math.max(0, 100 - first.length);
  return { value: [...first, ...next.slice(0, remaining)], truncated: next.length > remaining };
}
