// History and restore (CT11): a record's versions, one version's body, and an old version made
// the draft again. Plain functions; their routes and actions are added with the others.
export {
  draftWouldBeReplaced,
  type ReplacedDraft,
  type RestoreInput,
  restoreVersion,
} from './restore.ts';
export {
  blockChanges,
  getVersionBody,
  listVersions,
  type VersionChanges,
  type VersionEntry,
  type VersionState,
} from './versions.ts';
