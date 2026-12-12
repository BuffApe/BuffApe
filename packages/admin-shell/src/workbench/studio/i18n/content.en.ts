// The studio's Content place (CT14): pieces, kinds, blocks and templates. What a piece or the
// product writes (names of kinds and blocks, templates' labels, sample text) is data, never here.
export default {
  'studio.frame.page.content': 'Content',
  'studio.content.lead':
    'What your product publishes: its pieces, the kinds of record they add, their blocks and templates.',
  'studio.content.tab.pieces': 'Pieces',
  'studio.content.tab.kinds': 'Kinds',
  'studio.content.tab.blocks': 'Blocks',
  'studio.content.tab.templates': 'Templates',
  'studio.content.add': 'Add a piece',
  'studio.content.addNamed': 'Add {name}',
  'studio.content.open': 'Open',
  'studio.content.back': 'Back',
  'studio.content.version': 'v{v}',
  'studio.content.loading': 'Reading your content…',
  'studio.content.unavailable':
    'The development database isn’t answering, so content can’t be read. Start the stack in Dev, then try again.',
  'studio.content.retry': 'Try again',
  'studio.content.usage.live':
    '{count, plural, =0 {Not used on any live page} one {Used on # live page} other {Used on # live pages}}',
  'studio.content.usage.liveRecords':
    '{count, plural, =0 {No live records} one {# live record} other {# live records}}',
  'studio.content.usage.drafts': '{count, plural, one {and # draft} other {and # drafts}}',
  'studio.content.piece.docs': 'Docs',
  'studio.content.piece.docs.line':
    'Documentation pages at /docs, with a sidebar, search and pages agents can read.',
  'studio.content.piece.blog': 'Blog',
  'studio.content.piece.blog.line':
    'Posts at /blog, with topics, authors, an index and an RSS feed.',
  'studio.content.piece.site': 'Pages',
  'studio.content.piece.site.line':
    'Your site’s own pages: a home, a landing page, about and pricing.',
  'studio.content.piece.publish': 'Publish',
  'studio.content.piece.publish.line':
    'The base every piece builds on: drafts, publishing, history, media and the deploy check.',
  'studio.content.piece.other': 'A piece of your product',
  'studio.content.empty.title': 'No content pieces yet',
  'studio.content.empty.line':
    'A piece adds something to write and publish: a kind of record, its blocks, its templates and its public pages.',
  'studio.content.empty.base':
    'Comes with any of the others. Add it alone only to declare kinds of your own.',
  'studio.content.empty.foot':
    'Each piece is added with one command, run in your product’s folder.',
  'studio.content.pieces.in':
    '{count, plural, one {# piece in this product} other {# pieces in this product}}',
  'studio.content.pieces.base': 'The base',
  'studio.content.pieces.counts':
    '{kinds, plural, =0 {No kinds} one {# kind} other {# kinds}} · {blocks, plural, one {# block} other {# blocks}} · {templates, plural, =0 {no templates} one {# template} other {# templates}}',
  'studio.content.pieces.more': 'Also available:',
  'studio.content.addSheet.notNow': 'Not now',
  'studio.content.addSheet.how': 'How it is added',
  'studio.content.addSheet.copy': 'Copy the command',
  'studio.content.addSheet.copied': 'Copied',
  'studio.content.addSheet.then':
    'Run it in a terminal in your product’s folder, and confirm what it grants when it asks. {name} shows here once you reload this page.',
  'studio.content.addSheet.none':
    'It holds no one’s data outside your product and calls no outside service.',
  'studio.content.kind.sub':
    'A kind from {piece}, drawn in the {layout, select, docs {docs} blog {post} other {page}} layout.',
  'studio.content.kind.fields': '{count, plural, one {# field} other {# fields}}',
  'studio.content.kind.rules': 'Where it lives',
  'studio.content.kind.path': 'Path',
  'studio.content.kind.listed': 'Listed',
  'studio.content.kind.listedYes': 'Yes: in the sitemap and search once live',
  'studio.content.kind.listedNo': 'No: never in the sitemap or search',
  'studio.content.kind.feed': 'Feed',
  'studio.content.kind.feedYes': 'Yes: its live records, newest first',
  'studio.content.kind.feedNo': 'None',
  'studio.content.kind.records': 'Records',
  'studio.content.kind.roles': 'Who may do what',
  'studio.content.kind.foot': 'A field of your own is added in your code, never inside the piece.',
  'studio.content.kind.none': 'No kinds yet: a piece brings its kinds.',
  'studio.content.role.writer': 'Writer',
  'studio.content.role.editor': 'Editor',
  'studio.content.role.owner': 'Owner',
  'studio.content.role.machines': 'Agents and apps',
  'studio.content.role.gains': '{count, plural, one {# action} other {# actions}}',
  'studio.content.field.required': 'Required',
  'studio.content.field.optional': 'Optional',
  'studio.content.field.default': 'Default {value}',
  'studio.content.field.from.core': 'Every record',
  'studio.content.field.from.piece': 'From the piece',
  'studio.content.field.from.product': 'Yours',
  'studio.content.type':
    '{type, select, text {Text} path {Path} blocks {Blocks} list {List of text} bool {Yes or no} number {Number} date {Date and time} id {Reference} other {Other}}',
  'studio.content.blocks.piece': 'Piece',
  'studio.content.blocks.noSample': 'This block draws nothing with sample content.',
  'studio.content.blocks.foot':
    'Counts are live records whose published version uses the block, on this computer’s development data.',
  'studio.content.blocks.ahead':
    'Version {to} waits for {count, plural, one {# record} other {# records}}',
  'studio.content.change.sub':
    'Version {to} replaces version {from}, with an upgrade for every record saved before.',
  'studio.content.change.after': 'After',
  'studio.content.check.clean':
    '{count, plural, one {# record upgrades cleanly} other {All # records upgrade cleanly}}',
  'studio.content.check.cleanLine':
    'The deploy check will let this release through. Records upgrade when each is next read or saved; nothing is rewritten at deploy.',
  'studio.content.check.refused':
    '{count, plural, one {# record would break: the deploy would be refused} other {# records would break: the deploy would be refused}}',
  'studio.content.check.refusedLine':
    '{clean} of {total} upgrade cleanly. Fix the records below, or make the upgrade handle them, then check again.',
  'studio.content.check.break':
    '{count, plural, one {# record would break} other {# records would break}}',
  'studio.content.check.open': 'Open in the console',
  'studio.content.check.again': 'Check again',
  'studio.content.check.where':
    'Checked {at} on this computer’s development data. The deploy checks production again, read-only, before anything restarts:',
  'studio.content.status.published': 'Live',
  'studio.content.status.draft': 'Draft',
  'studio.content.status.previous': 'Earlier',
  'studio.content.templates.count': '{count, plural, one {# template} other {# templates}}',
  'studio.content.templates.blocks': '{count, plural, one {# block} other {# blocks}}',
  'studio.content.templates.start': 'Start a draft from this',
  'studio.content.templates.addFirst': 'Add {name} to use this',
  'studio.content.templates.notIn': 'Its templates show here once it’s added.',
  'studio.content.templates.none': 'No templates yet: a piece brings its templates.',
  'studio.content.templates.foot':
    'A draft from a template is saved like any other: checked, never published until someone publishes it.',
  'studio.content.templates.failed': 'The draft couldn’t be made: {reason}',
  'studio.content.addSheet.adds': 'What it adds',
  'studio.content.adds.kind': 'A kind',
  'studio.content.adds.blocks': 'Blocks',
  'studio.content.adds.templates': 'Templates',
  'studio.content.adds.also': 'Also',
  'studio.content.adds.starters': 'Starter drafts',
  'studio.content.adds.startersLine':
    'A draft from each template on the first run, for a kind with no records yet; nothing is published',
  'studio.content.adds.docs.kind': 'Doc pages at /docs/…',
  'studio.content.adds.docs.blocks': 'Callout, steps, tabs, cards, accordion, code group, image',
  'studio.content.adds.docs.also': 'Docs navigation, search, .md pages and llms.txt',
  'studio.content.adds.blog.kind': 'Posts at /blog/…, with topics and authors',
  'studio.content.adds.blog.also': 'The blog index, the post page and an RSS feed',
  'studio.content.adds.site.kind': 'Pages at / and /<path>',
  'studio.content.adds.site.blocks': 'Hero, features, steps, quote, FAQ, cards, band',
  'studio.content.adds.site.templates': 'Home, landing, about, pricing',
  'studio.content.adds.publish.also':
    'Drafts, publishing, history, media and the deploy check; no kind of its own',
  'studio.content.devOnly': 'The Content place reads this computer’s development data only.',
  'studio.content.change.branch': 'On the branch',
  'studio.content.check.others':
    'This block’s records upgrade cleanly, but other records would stop the deploy',
  'studio.content.check.othersLine':
    'Another block’s records fail the deploy check. Open that block to fix them, then check again.',
  'studio.content.problem.unknown_type': 'This release has no such block',
  'studio.content.problem.newer_version': 'Saved by a newer release',
  'studio.content.problem.missing_upgrade': 'No upgrade from its version',
  'studio.content.problem.upgrade_failed': 'Its upgrade failed',
  'studio.content.problem.invalid_settings': 'Its settings no longer fit',
  'studio.content.problem.duplicate_id': 'Two blocks share one ID',
  'studio.content.problem.not_allowed': 'Its kind doesn’t allow this block',
};
