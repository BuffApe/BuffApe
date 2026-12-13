export const en = {
  'structure.control':
    '{row}: this line contains an unsupported line break or control character. Use LF, CRLF or CR line endings.',
  'structure.source': '{row} ("{text}")',
  'structure.noteShape':
    '{row}: use plain notes at the start of the line: a letter or digit, or - / * and a space, at least three letters or digits, no HTML tags and at most one |.',
  'structure.headerColumn':
    '{row}: use "{column}" for column {number}; the header must have exactly five columns.',
  'structure.extraColumn':
    '{row}: remove the extra column "{column}"; the header must have exactly five columns.',
  'structure.separator':
    '{row}: the separator for column "{column}" must use hyphens with optional end colons.',
  'structure.before': '{row}: use only # Title lines or blank lines before the table.',
  'structure.contiguous':
    '{row}: keep the table in one block, with no blank lines; put notes after its last row.',
  'structure.table': 'Use one structure table: Section, First screen, Who, Place, Main.',
  'structure.row': 'Row {number}',
  'structure.fields': '{row}: fill in Section, Who and Place in a five-column row.',
  'structure.first': '{row} needs a first screen. Choose where this section opens.',
  'structure.key': '{row}: {screen} is not a screen key. Use its route or console screen name.',
  'structure.unknown': '{row}: the first screen {screen} was not found in the product’s screens.',
  'structure.planned':
    '{row}: {screen} is planned in {change}, but that change does not list it under its screens. Add it there, or name an existing screen.',
  'structure.repeated':
    '{row}: another section has this name in the same place for the same people.',
  'structure.main': '{row}: Main must be yes or no. File order ranks the main sections.',
  'structure.empty': 'Name at least one section and its first screen.',
  'structure.notes':
    'Add short notes for nested screens and their return targets, phone and wide screens.',
  'structure.surfaceMissing':
    'Draft the structure first; then choose which screen size comes first: a computer or a phone.',
  'structure.surfaceFailed': 'Your screen size choice could not be saved. Try again.',
  'structure.surface':
    '{row}: write the Surface line once, before the table, as Surface: desktop or Surface: phone.',
};
