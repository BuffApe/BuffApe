/** What the agent reads when a call crosses a limit or a person refuses it. */
export const en = {
  'limits.secrets':
    '`{part}` is not allowed here: it reaches a folder of sign-ins or keys. Work without it.',
  'limits.deploy': '`{part}` is not allowed here: only a person deploys, from the studio.',
  'limits.push':
    '`{part}` is not allowed here: the studio saves and shares the work, not the agent.',
  'limits.settings': '`{part}` is not allowed here: production settings stay with a person.',
  'limits.publish':
    '`{part}` is not allowed here: publishing a package stays with a person, from their own terminal.',
  'limits.release':
    '`{part}` is not allowed here: publishing a release stays with a person, from their own terminal.',
  'limits.approval':
    '`{part}` is not allowed here: approval records (`prototype/versions/`) are written only by the studio, when a person approves.',
  'limits.commit':
    '`{part}` is not allowed here: on Autopilot the studio saves a design step’s work; the agent makes no commit.',
  'limits.consent':
    '`{part}` is not allowed here: the person answers usage sharing, the letter and problem reports in the studio itself.',
  'limits.download': '`{part}` downloads from the network: the person must allow it, and did not.',
  'limits.unsure.mention':
    'This command mentions `{mention}`, and the studio couldn’t tell if it runs it: the person must allow it, and did not.',
  'limits.unsure.pattern':
    'This command uses a pattern that could reach `{mention}`; the studio couldn’t tell: the person must allow it, and did not. Name the files you need.',
  'limits.unsure.budget':
    'This command is too long or too deeply nested for the studio to read: the person must allow it, and did not. Run shorter commands, one at a time.',
  'limits.unsure.heredoc':
    'A here-document in this command never reaches its end line, so the studio couldn’t tell what runs after it: the person must allow it, and did not.',
  'limits.unsure.stdin':
    'This command hands a shell or interpreter its script on standard input, which the studio can’t read: the person must allow it, and did not. Run the command itself.',
  'limits.unsure.expression':
    '`Invoke-Expression` (`iex`) runs text as a command, so the studio couldn’t tell what it runs: the person must allow it, and did not.',
  'limits.never.mention':
    'This command mentions `{mention}`, and the studio couldn’t tell if it runs it, so it did not run. Write the command so it plainly doesn’t, or search with your file tools.',
  'limits.never.pattern':
    'This command uses a pattern that could reach `{mention}`, and the studio couldn’t tell, so it did not run. Name the files you need.',
  'limits.never.unread':
    'The studio couldn’t read what this command runs (a script on standard input, a here-document with no end, `Invoke-Expression`, or a command too long or too deeply nested to read), so it did not run. Write the script to a file and run the file.',
  'limits.never.download':
    '`{part}` downloads from the network, and this product skips permission prompts, so it did not run: no one is asked, and the studio can’t tell where a download saves its file. Carry on another way: read a web page with your web tool (WebFetch), try the product’s own server through its tests or a script file you write and run, and look for a file you need with your file tools.',
  'limits.never.asked':
    '`{parts}` waits for a person’s OK, and this product skips permission prompts, so it did not run. Do the work another way.',
  'limits.never.unplaced':
    'The studio couldn’t tell where this command writes (after a `cd` it can’t follow, such as `cd $DIR`, `cd ~` or `popd`, or to a path held in a variable such as `$S`), so it did not run. Run it again with each folder and path written out, or make the edit with your file tools.',
  'limits.outside': '`{parts}` is not allowed here; run `{allowed}` alone.',
  'limits.refused': 'The person did not allow `{parts}`. Do the work another way, or ask them.',
  'limits.unreadable': 'The studio could not read this call, so it was not run.',
  'limits.ended': 'Nobody answered in time, so `{parts}` was not run.',
} as const;
