/**
 * The hold file's name, in a module with no imports: the turn permissions read it while the merge
 * modules may still be loading (merge-hold imports merge-claims, which reaches back to chat).
 */
export const mergeHoldName = 'ape-autopilot-merge-hold';
