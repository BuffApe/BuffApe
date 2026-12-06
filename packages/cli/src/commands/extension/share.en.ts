export const en = {
  'share.new.command':
    'Start an extension built to share in this product: packages/<key> with its own tables, neutral words, tests on its own small product and its guide',
  'share.new.key':
    'The key is lowercase letters and digits, starting with a letter (sms, invoices2)',
  'share.new.product': 'Run it in a product: no buffcore.config.ts here',
  'share.new.exists': '{path} already exists: pick another key, or keep building that one',
  'share.new.made':
    "Started {path} ({name}). Install it with pnpm ape add ./{path}; its tests run with the product's, and pnpm ape check compatible ./{path} checks it as the catalog will.",
  'share.pack.command':
    'Write a submission bundle for the catalog the product names: the package, its check report and the scan. Never publishes or calls the network',
  'share.pack.out': 'the folder the bundle goes in (default .ape/pack)',
  'share.pack.missing': 'No extension at {path} (pnpm ape extension new <key> starts one)',
  'share.pack.refused':
    'Not packed: {count, plural, one {# finding} other {# findings}} to take out first (each named, never its value):',
  'share.pack.secret': '{file}:{line}: a secret ({rule})',
  'share.pack.secretFile': '{file}: a secret or data file, by its name',
  'share.pack.email': '{file}:{line}: an email address that looks real (use example.com)',
  'share.pack.phone': '{file}:{line}: a phone number that looks real (use 555-0100 to 555-0199)',
  'share.pack.name':
    '{file}:{line}: the product\'s own name, "{name}" (an extension\'s words name no product)',
  'share.pack.nameFile': '{file}: the product\'s own name, "{name}", in its path',
  'share.pack.hidden':
    '{file}: a hidden file or folder, never shipped (only .gitignore, .npmignore and .editorconfig are)',
  'share.pack.notText':
    '{file}: not text pack can scan (an archive or another binary); only text, images and fonts ship',
  'share.pack.outside': 'The bundle goes inside .ape/pack/ in the product: {out} is not there',
  'share.pack.notBundle': '{path} exists and is not a bundle pack wrote; move it away first',
  'share.new.installed': '{key} is installed already: pick another key, or its tables would clash',
  'share.new.reserved': '{key} is a name Windows keeps for itself: pick another key',
  'share.pack.done':
    'Bundle written to {path}, for {catalog}. Nothing was sent: a person submits it.',
  'share.pack.noCatalog': 'no catalog named in buffcore.config.ts yet',
  'share.pack.checks': 'Checks: {state}. The report is check-report.json.',
  'share.pack.passed': 'passed',
  'share.pack.failed': 'not passed yet, see the report',
  'share.pack.touches': 'It can touch: reads {reads}; hosts {hosts}; places {places}',
  'share.pack.license': 'Licence: {license}',
  'share.pack.screens': 'Screens: {screens}',
  'share.pack.none': 'none',
} as const;
