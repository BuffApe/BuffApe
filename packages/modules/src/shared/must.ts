/** A row that must be there (an item's live version, a run's set): an error when it isn't. */
export async function must<T>(row: Promise<T | null>, what: string): Promise<T> {
  const found = await row;
  if (!found) throw new Error(`${what} is missing`);
  return found;
}
