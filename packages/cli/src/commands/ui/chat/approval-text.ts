/**
 * The approval records' fallbacks, for what one part's words cannot show. A pipe that hands a
 * folder holding the records to a program that writes what it is given (`gci -r prototype |
 * Set-Content`, `ls prototype | xargs rm`) is refused. A command whose text names both folders
 * and looks like a write (a writing program, or a redirect to a path that names a folder, a
 * variable or a pattern) is refused when any of its parts is more than a read, and sent to the
 * card when every part only reads (`cd prototype; echo x > versions/a`). Plain Node only.
 */

import { folderUnsure, holdsRecords } from './approval-folders.ts';
import { names, onlyReads, programAt, TREE_WRITES } from './approval-writes.ts';
import { commandParts, ESCAPE, partWords, programName, type Shell } from './command-parts.ts';

/** Programs that take the paths to write from a pipe: item cmdlets, `xargs`. */
const PIPED = new Set(
  [...TREE_WRITES].filter((name) => !/^(?:tee|tee-object|out-file)$/.test(name)),
);
const EACH = new Set(['foreach-object', 'foreach', '%']);

/** A pipe's stage that writes what it is given: `sed -i`, a `%` block holding a writer. */
function pipeWriter(words: string[]): boolean {
  const at = programAt(words);
  const name = programName(words[at] ?? '');
  const rest = words.slice(at + 1);
  if (name === 'sed') return rest.some((word) => /^(?:-[a-zA-Z]*i|--in-place)/.test(word));
  if (EACH.has(name))
    return rest.some((word) => PIPED.has(programName(word.replace(/^[{(;]+/, ''))));
  return PIPED.has(name);
}
/** The shell's folder named where a part's words cannot read it: `(Get-Location)`, `(pwd)`. */
const HERE = /\((?:get-location|gl|pwd)\)|\$\((?:pwd|get-location)\)/i;

/** A pipe from a folder holding the records into a program that writes what it is given. */
function pipedWrite(command: string, cwd: string, folders: boolean): boolean {
  return command.split(/\r?\n|;|&&|\|\|/).some((statement) => {
    const stages = statement.split(/(?<!\|)\|(?!\|)/).map((stage) => partWords(stage));
    return stages.some(
      (words, index) =>
        index > 0 &&
        pipeWriter(words) &&
        stages
          .slice(0, index)
          .some((earlier) =>
            earlier.some((w) => names(w, cwd) || (folders && holdsRecords(w, cwd))),
          ),
    );
  });
}

const PROTOTYPE = /(?<![\w.-])prototype(?![\w-])/i;
const VERSIONS = /(?<![\w.-])versions(?![\w.-])/i;
/** A redirect whose target names a folder, a variable or a pattern (not `/tmp/x`, `out.json`). */
const REDIRECT = /(?<![-=<>])>>?\|?(?![&=>])\s*(?:\S*(?:prototype|versions)|[$`*?{[%~])/i;
const WRITERS = new RegExp(
  `(?<![\\w.-])(?:${[
    'cp|mv|tee|dd|install|ln|rsync|touch|truncate|mkdir|rm|rmdir|unlink|tar|unzip|7z|patch',
    'perl|node|deno|bun|python[\\d.]*|py|ruby|php|copy|move|ren|rename|del|erase',
    'xcopy|robocopy|set-content|add-content|out-file|new-item|copy-item|move-item|rename-item',
    'remove-item|tee-object|sc|ac|ni|cpi|mi|rni|ri|checkout|restore|apply|am|stash|reset',
    'clean|switch|merge|pull|cherry-pick|revert|rebase|read-tree|checkout-index|update-index',
    'write(?:all|file)\\w*|append\\w*',
  ].join(
    '|',
  )})(?![\\w-])|\\[(?:system\\.)?io\\.|(?<![\\w.-])(?:sed|perl)\\s[^|;&]*?\\s(?:-[a-zA-Z]*i|--in-place)`,
  'i',
);

/** The text names both folders and looks like a write, its quotes and escapes taken out too. */
function looksLikeWrite(command: string): boolean {
  const joined = command.replace(/[\\`^]\r?\n/g, '');
  const plain = joined.replace(/['"`^]/g, '').replace(/\\(?=[\w.])/g, '');
  return [joined, plain].some(
    (text) =>
      PROTOTYPE.test(text) && VERSIONS.test(text) && (REDIRECT.test(text) || WRITERS.test(text)),
  );
}

/**
 * What the approval fallbacks say of a command: refuse, ask the person, or nothing. `unplaced`
 * asks too, for a write whose place can't be read (after a `cd` it can't follow, or to a path
 * in a variable); under Never ask it is refused with words of its own (never-ask.ts).
 */
export function approvalText(
  command: string,
  shell: Shell,
  cwd: string,
  folders = false,
): 'deny' | 'ask' | 'unplaced' | undefined {
  if (pipedWrite(command, cwd, folders)) return 'deny';
  if (folders && HERE.test(command) && WRITERS.test(command)) return 'deny';
  const parts = commandParts(command, shell).map((part) => partWords(part));
  if (looksLikeWrite(command)) return parts.every((words) => onlyReads(words)) ? 'ask' : 'deny';
  // What a design turn writes where the parse cannot place it: the person's card.
  if (!folders) return;
  const plain = commandParts(command, shell).map((part) => partWords(part, ESCAPE[shell]));
  if (folderUnsure(parts, cwd, plain)) return 'unplaced';
}
