// What a migration's SQL takes away from the schema a running release reads: a table or column
// dropped or renamed, a column's type changed, a column made required, or a required column added
// with no default (the running release's inserts leave it out). Pure: `ape migrate check` compares
// it with what the running release reads. Plain statements only, as `ape migrate create` writes
// them; what a `do $$ … $$` block does is not read.

export type Removal =
  | { kind: 'drop-table' | 'rename-table'; table: string }
  | {
      kind: 'drop-column' | 'rename-column' | 'not-null' | 'required-column';
      table: string;
      column: string;
    }
  | { kind: 'type'; table: string; column: string; type: string };

const NAME = String.raw`(?:"[^"]+"|[\w$]+)`;
const QUALIFIED = String.raw`(?:${NAME}\.)?${NAME}`;

/** A name as Postgres reads it: quoted as written, unquoted in lower case, without its schema. */
export function nameOf(text: string): string {
  const last = text.match(new RegExp(`${NAME}$`))?.[0] ?? text;
  return last.startsWith('"') ? last.slice(1, -1) : last.toLowerCase();
}

/** Split on commas outside parentheses and quotes: an `alter table`'s actions. */
function actionsOf(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === ',' && depth === 0) {
      parts.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(text.slice(start).trim());
  return parts.filter(Boolean);
}

const re = (pattern: string) => new RegExp(pattern, 'i');
const DROP_TABLE = re(
  String.raw`^drop\s+table\s+(?:if\s+exists\s+)?(.+?)(?:\s+(?:cascade|restrict))?$`,
);
const ALTER_TABLE = re(
  String.raw`^alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?(${QUALIFIED})\s+(.+)$`,
);
const RENAME_TABLE = re(String.raw`^rename\s+to\s+`);
const RENAME_COLUMN = re(String.raw`^rename\s+(?:column\s+)?(${NAME})\s+to\s+`);
const DROP_COLUMN = re(String.raw`^drop\s+(?:column\s+)?(?:if\s+exists\s+)?(${NAME})`);
const COLUMN_TYPE = re(
  String.raw`^alter\s+(?:column\s+)?(${NAME})\s+(?:set\s+data\s+)?type\s+(.+?)(?:\s+(?:using|collate)\s.*)?$`,
);
const NOT_NULL = re(String.raw`^alter\s+(?:column\s+)?(${NAME})\s+set\s+not\s+null$`);
const ADD_COLUMN = re(String.raw`^add\s+(?:column\s+)?(?:if\s+not\s+exists\s+)?(${NAME})\s+(.+)$`);
/** Actions on constraints, not columns. */
const CONSTRAINT = re(
  String.raw`^(?:add|drop|rename|alter|validate)\s+(?:constraint|primary|unique|foreign|check|exclude)\b`,
);

/** One `alter table` action, if it takes something away. */
function actionRemoval(table: string, action: string): Removal | undefined {
  if (CONSTRAINT.test(action)) return undefined;
  if (RENAME_TABLE.test(action)) return { kind: 'rename-table', table };
  let m = RENAME_COLUMN.exec(action);
  if (m) return { kind: 'rename-column', table, column: nameOf(m[1] as string) };
  m = DROP_COLUMN.exec(action);
  if (m) return { kind: 'drop-column', table, column: nameOf(m[1] as string) };
  m = COLUMN_TYPE.exec(action);
  if (m)
    return { kind: 'type', table, column: nameOf(m[1] as string), type: (m[2] as string).trim() };
  m = NOT_NULL.exec(action);
  if (m) return { kind: 'not-null', table, column: nameOf(m[1] as string) };
  m = ADD_COLUMN.exec(action);
  const definition = m?.[2] ?? '';
  if (m && /\bnot\s+null\b/i.test(definition) && !/\b(?:default|generated)\b/i.test(definition))
    return { kind: 'required-column', table, column: nameOf(m[1] as string) };
  return undefined;
}

/** What a migration's `up` takes away, statement by statement, in order. */
export function removalsOf(sql: string): Removal[] {
  const removals: Removal[] = [];
  const statements = sql.split(/;\s*(?:\n|$)/).map((s) => s.replace(/\s+/g, ' ').trim());
  for (const statement of statements.filter(Boolean)) {
    const drop = DROP_TABLE.exec(statement);
    if (drop) {
      for (const table of actionsOf(drop[1] as string))
        removals.push({ kind: 'drop-table', table: nameOf(table) });
      continue;
    }
    const alter = ALTER_TABLE.exec(statement);
    if (!alter) continue;
    const table = nameOf(alter[1] as string);
    for (const action of actionsOf(alter[2] as string)) {
      const removal = actionRemoval(table, action);
      if (removal) removals.push(removal);
    }
  }
  return removals;
}

/** A column's type as the database has it (`information_schema.columns`). */
export interface ColumnType {
  dataType: string;
  length: number | null;
}

/**
 * Whether changing a column to `type` only widens it, so the running release still reads and
 * writes it: a `varchar` made longer, or `text`. Any other change is taken as narrowing.
 */
export function widens(from: ColumnType | undefined, type: string): boolean {
  if (from?.dataType !== 'character varying') return false;
  const to = type.toLowerCase().replace(/\s+/g, ' ');
  if (to === 'text' || to === 'varchar' || to === 'character varying') return true;
  const length = /^(?:varchar|character varying)\s*\(\s*(\d+)\s*\)$/.exec(to)?.[1];
  // An unbounded varchar given a length narrows it.
  return length !== undefined && from.length !== null && Number(length) >= from.length;
}

/** How a removal reads in a sentence. */
export function describe(removal: Removal): string {
  const column = 'column' in removal ? `${removal.table}.${removal.column}` : '';
  switch (removal.kind) {
    case 'drop-table':
      return `drops the table ${removal.table}`;
    case 'rename-table':
      return `renames the table ${removal.table}`;
    case 'drop-column':
      return `drops the column ${column}`;
    case 'rename-column':
      return `renames the column ${column}`;
    case 'type':
      return `changes the type of ${column} to ${removal.type}`;
    case 'not-null':
      return `makes ${column} required`;
    case 'required-column':
      return `adds ${column}, required with no default, to a table the running release writes`;
  }
}
