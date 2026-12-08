// English words of plan-sources/: `ape i18n extract` reads `*.en.ts` files for the keys code uses.
export const en = {
  'planSources.help': 'The plan’s files: what a person brings to plan from',
  'planSources.sourcesHelp': 'Files people bring to plan from, kept in plan/sources/',
  'planSources.addHelp':
    'Copy files and folders (a .zip is unpacked) into plan/sources/, keeping their folders',
  'planSources.files':
    'plan/sources/ holds at most {max} files; this would make {count}. Nothing was added.',
  'planSources.bytes':
    'plan/sources/ holds at most {max} MB; this would make {size} MB. Nothing was added.',
  'planSources.path':
    '{path} would land outside plan/sources/ (.., an absolute path or a link). Nothing was added.',
  'planSources.link': '{path} is a link; bring the file or folder itself. Nothing was added.',
  'planSources.name':
    '{path} has a name some disks can’t keep (a colon, a device name such as CON or NUL, a trailing dot or space, one of < > " | ? *, a control character, or a part that is too long). Rename it. Nothing was added.',
  'planSources.long':
    '{path} has a path longer than {max} characters inside plan/sources/. Shorten it. Nothing was added.',
  'planSources.twice': '{path} comes twice in what you added. Keep one. Nothing was added.',
  'planSources.clash':
    '{path} would be both a file and a folder in plan/sources/. Rename one of them. Nothing was added.',
  'planSources.tooLarge':
    'These files are more than {max} MB together; plan/sources/ holds at most {max} MB. Nothing was added.',
  'planSources.missing': '{path} doesn’t exist. Nothing was added.',
  'planSources.zip.path':
    '{path} holds {entry}, which would land outside its folder. Nothing was added.',
  'planSources.zip.invalid': '{path} isn’t a zip that can be opened. Nothing was added.',
  'planSources.secret':
    '{path}, line {line}, looks like a secret ({rule}). Take it out and add the file again. Nothing was added.',
  'planSources.cutNot':
    '{path} can only be left out: what looks like a key in it cannot be cut out safely. Nothing was added.',
  'planSources.secretFile':
    '{path} is a secret by its name (.env, a key or a dump). Nothing was added.',
  'planSources.added': 'Added {count, plural, one {# file} other {# files}} to plan/sources/:',
  'planSources.kept': 'Kept, not read: {files}',
  'planSources.skipped': 'Skipped (history, packages and hidden files): {files}',
  'planSources.none': 'Nothing was added.',
};
