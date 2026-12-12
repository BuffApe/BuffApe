/** Content strings: the English source. */
export default {
  'content.actions.create_preview_token': 'Open a content preview',
  'content.actions.add_variant': 'Add a language version',
  'content.actions.create_item': 'Create a content item',
  'content.actions.save_draft': 'Save a content draft',
  'content.actions.create_set': 'Create a content set',
  'content.actions.add_to_set': 'Add a draft to a set',
  'content.actions.remove_from_set': 'Remove a draft from a set',
  'content.actions.submit_set': 'Send a content set for review',
  'content.actions.send_back_set': 'Send a content set back for changes',
  'content.actions.publish_set': 'Publish a content set',
  'content.actions.roll_back_set': 'Restore the content before a set was published',
  'content.errors.kindUnknown': "There's no content kind with that name.",
  'content.errors.itemExists': 'An item with that kind, key and language already exists.',
  'content.errors.itemInSet':
    "One of this item's drafts is in a set that is still open. Publish the set or take the draft out first.",
  'content.errors.setEmpty': 'Add at least one draft to the set first.',
  'content.errors.versionNotAddable': "Only a draft that isn't in another set can be added.",
  'content.errors.rollBackStale':
    "Something newer has gone live since this set was published, so it can't be rolled back.",
  'content.errors.kindGuarded': 'Use {action} for this kind of content.',
  'content.errors.notLive': 'This item isn’t published.',
  'content.errors.sourceNotLive': 'Publish this item before adding a language to it.',
  'content.errors.previewInvalid': 'This preview has ended. Open it again from the admin console.',
  'content.errors.previewProfile': 'A preview can only show a test profile.',
  'content.errors.setState.drafting': "This set hasn't been submitted for review yet.",
  'content.errors.setState.qa':
    "A generation run is working on this set. Its drafts can't change until the run finishes.",
  'content.errors.setState.in_review': 'This set is waiting for review. Send it back to change it.',
  'content.errors.setState.published':
    "This set is published. To change what's live, publish a new set.",
  'content.errors.setState.rolled_back': "This set was rolled back, so it can't change.",
} satisfies Record<string, string>;
