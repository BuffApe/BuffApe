// Whether a commit's paths name the same files on every file system, checked before Record's copy
// writes one. Refused on every platform, so the answer does not depend on where Record runs:
// - two paths equal once case and Unicode form are folded, the whole path or any folder of it
//   (`notes.ts` and `Notes.ts`, `Design/` and `design/`): a case-insensitive disk holds one;
// - a name Windows cannot hold or reads as another file: a reserved character (`notes.ts::$DATA`),
//   a trailing dot or space (`notes.ts.`), or a short-name alias (`PROTOT~1`).
// Writing each file with exclusive create (`wx`) stays as the second guard.
const unportable = /[<>:"|?*\\\p{Cc}]|[. ]$|~\d+(\.[^.]{0,3})?$/u;

export function portablePaths(paths: readonly string[]): boolean {
  const folded = [new Map<string, string>(), new Map<string, string>()];
  for (const path of paths) {
    const parts = path.split('/');
    if (parts.some((part) => part === '' || unportable.test(part))) return false;
    for (let end = 1; end <= parts.length; end++) {
      const prefix = parts.slice(0, end).join('/');
      const form = prefix.normalize('NFC');
      for (const [i, key] of [form.toLowerCase(), form.toUpperCase()].entries()) {
        const seen = folded[i]?.get(key);
        if (seen === undefined) folded[i]?.set(key, prefix);
        else if (seen !== prefix) return false;
      }
    }
  }
  return true;
}
