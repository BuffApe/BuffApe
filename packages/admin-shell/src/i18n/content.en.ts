/**
 * Content strings: items, their versions and languages, and sets. The English source; Spanish is
 * in `content.es.json`. Set states, banners, removing and rolling back use set review's words
 * (`inbox.en.ts`), so both screens say the same thing.
 */
export default {
  // Rail
  'admin.rail.content': 'Content',
  'admin.rail.contentItems': 'Items',
  'admin.rail.contentSets': 'Sets',
  'admin.rail.contentRuns': 'Runs',
  'admin.rail.contentTranslations': 'Translations',

  // Shared words
  'admin.content.field.key': 'Key',
  'admin.content.field.kind': 'Kind',
  'admin.content.field.language': 'Language',
  'admin.content.field.live': 'Live',
  'admin.content.field.draft': 'Draft',
  'admin.content.field.translates': 'Translates',
  'admin.content.field.version': 'Version',
  'admin.content.field.versions': 'Versions',
  'admin.content.field.state': 'State',
  'admin.content.field.set': 'Set',
  'admin.content.field.item': 'Item',
  'admin.content.field.effect': 'Goes live as',
  'admin.content.field.madeBy': 'Made by',
  'admin.content.field.created': 'Created',
  'admin.content.field.published': 'Went live',
  'admin.content.field.actions': 'Actions',
  'admin.content.outdated': 'Outdated',
  'admin.content.contentOf': 'Content of {key}, version {version}',
  'admin.content.version.number': 'Version {version}',
  'admin.content.version.option': 'Version {version} · {state}',
  'admin.content.version.byHand': 'Edited by hand',
  'admin.content.version.state.draft': 'Draft',
  'admin.content.version.state.published': 'Live',
  'admin.content.version.state.previous': 'Previous',

  // Items
  'admin.content.items.sub':
    'Everything the product publishes, in each language. Open an item to see its versions and edit its draft.',
  'admin.content.items.searchLabel': 'Find an item',
  'admin.content.items.searchField': 'Key',
  'admin.content.items.kindAll': 'All kinds',
  'admin.content.items.languageAll': 'All languages',
  'admin.content.items.listLabel': 'Content items',
  'admin.content.items.translation': 'Translation',
  'admin.content.items.nothingLive': 'Nothing live',
  'admin.content.items.empty': 'No content yet.',
  'admin.content.items.emptyFiltered': 'No item matches.',
  'admin.content.items.back': 'All items',

  // One item
  'admin.content.item.outdated': 'Outdated',
  'admin.content.item.outdatedBody':
    'The {language} source has published a newer version since this translation was made. Update the draft to match it.',
  'admin.content.item.inReview': 'The draft is in review',
  'admin.content.item.inReviewBody':
    '“{title}” is waiting for review in the Inbox, so its draft can’t change. Send the set back to edit it.',
  'admin.content.item.liveSince': 'Version {version}, live since {date}',
  'admin.content.item.draftInSet': 'Version {version}, in “{title}”',
  'admin.content.item.draftAlone': 'Version {version}, in no set yet',
  'admin.content.item.shown.draft': 'Draft · version {version}',
  'admin.content.item.shown.published': 'Live · version {version}',
  'admin.content.item.shown.previous': 'Version {version} · previous',
  'admin.content.item.noDraft': 'There is no draft. Editing starts one from this version.',
  'admin.content.item.languages': 'Languages',
  'admin.content.item.source': 'Source',
  'admin.content.item.history': 'History',
  'admin.content.item.historyLabel': 'Versions of this item, newest first',

  // Compare
  'admin.content.compare.action': 'Compare versions',
  'admin.content.compare.title': 'Compare versions',
  'admin.content.compare.sub': '{item} in {language}, two versions side by side.',
  'admin.content.compare.back': 'Back to the item',
  'admin.content.compare.start': 'Version',
  'admin.content.compare.end': 'Compared with',
  'admin.content.compare.same': 'These two versions have the same content.',

  // Edit the draft
  'admin.content.edit.action': 'Edit draft',
  'admin.content.edit.title': 'Edit draft',
  'admin.content.edit.sub': '{item} in {language}',
  'admin.content.edit.field': 'Content (JSON)',
  'admin.content.edit.from.draft': 'Changes the draft, version {version}.',
  'admin.content.edit.from.published': 'Starts a new draft from what is live, version {version}.',
  'admin.content.edit.from.previous': 'Starts a new draft from version {version}.',
  'admin.content.edit.status':
    'Saving checks the content. Nothing changes for people until a set with this draft is published.',
  'admin.content.edit.save': 'Save draft',
  'admin.content.edit.refused': 'The draft wasn’t saved',
  'admin.content.edit.fix': 'Fix what the message says, then save again.',
  'admin.content.edit.notJson':
    'This isn’t JSON yet. Check the quotes, commas, brackets and braces, then save again.',
  'admin.content.save.title': 'Save the draft of {item}',
  'admin.content.save.replaces': '{item}: draft version {version} changes to what you wrote.',
  'admin.content.save.starts': '{item}: a new draft starts as version {version}.',
  'admin.content.save.reach':
    'Nothing changes for people using the app until a set with this draft is published.',
  'admin.content.save.undo': 'Edit the draft again. What is live doesn’t change.',
  'admin.content.save.done': 'The draft is saved.',

  // Add a language
  'admin.content.addLanguage.action': 'Add a language',
  'admin.content.addLanguage.title': 'Add a language',
  'admin.content.addLanguage.help':
    'The new language starts as a draft copied from what is live in {source}. Translate the draft, then publish it in a set.',
  'admin.content.addLanguage.confirmTitle': 'Add {language} to {item}',
  'admin.content.addLanguage.change':
    'A {language} version of {item} starts as a draft, copied from what is live in {source}.',
  'admin.content.addLanguage.until':
    'People reading in {language} keep getting {source} until the draft is published in a set.',
  'admin.content.addLanguage.undo':
    'The new language can’t be removed, but nothing reaches people unless its draft is published.',
  'admin.content.addLanguage.ok': 'Add language',
  'admin.content.addLanguage.done': '{language} was added. Its draft is ready to translate.',

  // Sets
  'admin.content.sets.sub':
    'Drafts are published in sets. A set is reviewed in the Inbox and goes live all together.',
  'admin.content.sets.byState': 'Sets by state',
  'admin.content.sets.all': 'All',
  'admin.content.sets.listLabel': 'Content sets',
  'admin.content.sets.anyLanguage': 'Any language',
  'admin.content.sets.empty': 'No sets yet. Start one to review and publish drafts together.',
  'admin.content.sets.emptyFiltered': 'No set matches.',
  'admin.content.sets.back': 'All sets',

  // A new set
  'admin.content.newSet.action': 'New set',
  'admin.content.newSet.title': 'New set',
  'admin.content.newSet.help': 'A set holds drafts that are reviewed and published together.',
  'admin.content.newSet.name': 'Title',
  'admin.content.newSet.languageHelp': 'Choose a language only for a translation set.',
  'admin.content.newSet.confirmTitle': 'Start “{title}”',
  'admin.content.newSet.change': '“{title}” starts empty, for {kind} items.',
  'admin.content.newSet.translation': 'It is a translation set for {language}.',
  'admin.content.newSet.undo':
    'An empty set changes nothing for people. Leave it, or add drafts to it later.',
  'admin.content.newSet.ok': 'Start set',
  'admin.content.newSet.done': '“{title}” is ready for drafts.',

  // One set
  'admin.content.set.sub': 'Drafts in a set are reviewed and published together.',
  'admin.content.set.versionsLabel': 'Drafts in this set',
  'admin.content.set.count':
    '{count, plural, =0 {No drafts yet.} one {# draft.} other {# drafts.}}',
  'admin.content.set.sentBack': 'Sent back: change the drafts, then submit the set again.',
  'admin.content.set.empty': 'No drafts in this set yet',
  'admin.content.set.emptyBody': 'Add drafts to review and publish them together.',
  'admin.content.set.inReview': 'Waiting for review',
  'admin.content.set.inReviewBody':
    'The set is in the Inbox. Its drafts can’t change until it is approved or sent back.',
  'admin.content.set.openReview': 'Open the review',
  'admin.content.set.effect.first': 'New: nothing is live yet',
  'admin.content.set.effect.replaces': 'Replaces what is live',
  'admin.content.set.effect.live': 'Live now',
  'admin.content.set.effect.gone': 'No longer live',

  // Add drafts
  'admin.content.addDrafts.action': 'Add drafts',
  'admin.content.addDrafts.title': 'Add drafts to “{title}”',
  'admin.content.addDrafts.help':
    'Drafts that aren’t in a set yet. Switch on the ones to add; a draft belongs to one set at a time.',
  'admin.content.addDrafts.none':
    'Every draft is already in a set. Edit an item to start a new draft.',
  'admin.content.addDrafts.line': '{language} · version {version}',
  'admin.content.addDrafts.lineByHand': '{language} · version {version} · edited by hand',
  'admin.content.addDrafts.choose': 'Add {item} ({language})',
  'admin.content.addDrafts.count':
    '{count, plural, one {# draft joins the set:} other {# drafts join the set:}}',
  'admin.content.addDrafts.item': '{item}, version {version}',
  'admin.content.addDrafts.oneSet': 'A draft belongs to one set at a time.',
  'admin.content.addDrafts.undo': 'Remove a draft from the set while the set is being drafted.',
  'admin.content.addDrafts.ok': 'Add to set',
  'admin.content.addDrafts.done':
    '{count, plural, one {# draft was added.} other {# drafts were added.}}',
  'admin.content.remove.undo': 'Add the draft to the set again.',

  // Submit for review
  'admin.content.submit.action': 'Submit for review',
  'admin.content.submit.title': 'Submit “{title}” for review',
  'admin.content.submit.count':
    '{count, plural, one {# draft goes to review.} other {# drafts go to review.}}',
  'admin.content.submit.inbox':
    'A review opens in the Inbox. The drafts can’t change until it is approved or sent back.',
  'admin.content.submit.reach': 'Nothing is published yet: approving the set publishes it.',
  'admin.content.submit.undo':
    'The reviewer can send the set back with a note; it then returns to drafting.',
  'admin.content.submit.done': '“{title}” is waiting for review in the Inbox.',

  // Translations (v0.6, version P2)
  'admin.translations.sub':
    'How much of each language people can read: the words in the apps, the console and emails, and the content.',
  'admin.translations.cols.language': 'Language',
  'admin.translations.cols.strings': 'Words in the apps',
  'admin.translations.cols.content': 'Content',
  'admin.translations.cols.english': 'English',
  'admin.translations.cols.state': 'State',
  'admin.translations.source': 'Source',
  'admin.translations.missing': '{count, plural, one {# missing} other {# missing}}',
  'admin.translations.outdated': '{count, plural, one {# out of date} other {# out of date}}',
  'admin.translations.how':
    "Content is translated in Content, item by item or with a translation run. The apps' words are drafted in development with ape i18n translate, reviewed in the inbox, and written into the catalogs.",
  'admin.translations.back': 'All languages',
  'admin.translations.gapsSub': 'What people reading {language} still see in English.',
  'admin.translations.stringsMissing': 'Words not translated',
  'admin.translations.noStrings': 'Every word is translated into {language}.',
  'admin.translations.translateStrings':
    'In development, ape i18n translate {locale} drafts these for review in the inbox.',
  'admin.translations.contentGaps': 'Content',
  'admin.translations.noContent': 'All content is in {language}, and up to date.',
  'admin.translations.state.missing': 'Missing',
  'admin.translations.state.outdated': 'Out of date',
  'admin.translations.ofGaps': '{done} of {total}: {gaps}',
  'admin.translations.all': 'Complete ({total})',
  'admin.translations.onlySource': 'No language but the source is offered yet.',
} satisfies Record<string, string>;
