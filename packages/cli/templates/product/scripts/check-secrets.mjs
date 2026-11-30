#!/usr/bin/env node
// Pre-commit: refuse to commit secrets, keys, database dumps, or a product linked to local BuffCore source.
import { execSync } from 'node:child_process';

const staged = execSync('git diff --cached --name-only --diff-filter=ACMR', { encoding: 'utf8' })
  .split('\n')
  .filter(Boolean);
const forbidden = staged.filter((f) =>
  /(^|\/)\.env(\.(?!example$)[^/]*)?$|(^|\/)\.secrets\/|\.(db|sqlite|dump|pem|key|p12|pfx)$|(^|\/)id_(rsa|ed25519)$/.test(
    f,
  ),
);
if (forbidden.length) {
  console.error(`Refusing to commit secrets or data files:\n  ${forbidden.join('\n  ')}`);
  process.exit(1);
}
// Until BuffCore's first tag is published, products must stay linked: commit with APE_ALLOW_LINKED=1.
if (staged.includes('package.json') && process.env.APE_ALLOW_LINKED !== '1') {
  const json = execSync('git show :package.json', { encoding: 'utf8' });
  if (/"@buffcore\/[^"]+":\s*"link:/.test(json)) {
    console.error(
      'Refusing to commit linked BuffCore packages. Run `pnpm ape unlink` first (before BuffCore is published: APE_ALLOW_LINKED=1).',
    );
    process.exit(1);
  }
}
