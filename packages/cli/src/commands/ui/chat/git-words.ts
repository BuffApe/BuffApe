/**
 * A command's subcommand after a program's options (`git -C x push`): the options before it that
 * take a value skip that value. Plain Node only: the hook runs it.
 */

// Git's options before the subcommand that take the next word as their value.
const VALUED = new Set([
  '-C',
  '-c',
  '--git-dir',
  '--work-tree',
  '--namespace',
  '--super-prefix',
  '--config-env',
  '--attr-source',
]);

/** The first word after `from` that is not an option (or an option's value), and its index. */
export function subcommandAt(
  words: string[],
  from: number,
): { name: string; at: number } | undefined {
  for (let index = from; index < words.length; index++) {
    const word = words[index] as string;
    if (VALUED.has(word)) index++;
    else if (!word.startsWith('-')) return { name: word.toLowerCase(), at: index };
  }
}
export const subcommand = (words: string[], from: number) => subcommandAt(words, from)?.name;
