/**
 * Sensitive marks: a kind on an entity field (BuffCore's `contact` and `content`, plus a
 * product's own). Unmarked fields are ordinary. Marks drive redaction in logs and error reports
 * now, and export, deletion, retention and AI limits as those modules arrive.
 */
const marks = new Map<string, Record<string, string>>();

/** Declare marks next to the entity: `markSensitive('User', { name: 'contact', email: 'contact' })`. */
export function markSensitive(entity: string, fields: Record<string, string>): void {
  marks.set(entity, { ...marks.get(entity), ...fields });
}

export function marksFor(entity: string): Record<string, string> {
  return marks.get(entity) ?? {};
}

/** Every marked field name, for redaction by key in logs and error reports. */
export function sensitiveFieldNames(): Set<string> {
  const names = new Set<string>();
  for (const fields of marks.values()) for (const name of Object.keys(fields)) names.add(name);
  return names;
}
