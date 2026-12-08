// The caps and kinds of `plan/sources/`, in one place: the command and the studio's upload both
// read them (one implementation, `add.ts`).

/** The folder, relative to the product's root, that holds a product's planning inputs. */
export const SOURCES_DIR = 'plan/sources';
/** The folder's caps (files and bytes, the ones already there included), shared with the studio. */
export {
  SOURCES_MAX_BYTES as MAX_SOURCE_BYTES,
  SOURCES_MAX_FILES as MAX_SOURCE_FILES,
} from '@buffcore/contracts/workbench';
/** At most this much XML is read from one Word file for its Markdown copy... */
export const MAX_DOCX_XML = 2 * 1024 * 1024;
/** ...and from all of one addition's Word files together; past it, a file keeps no copy. */
export const MAX_DOCX_XML_TOTAL = 10 * 1024 * 1024;
/** A path inside plan/sources/ is at most this long: the `sources` attachment names each one. */
export const MAX_SOURCE_PATH = 500;

/**
 * Names a disk cannot keep: over 255 characters, a control character, a stream (`:`), a reserved
 * device, a trailing dot or space, `<>"|?*`.
 */
export function unsafeName(segment: string): boolean {
  return (
    Buffer.byteLength(segment) > 255 ||
    [...segment].some((char) => char.charCodeAt(0) < 32) ||
    /[:<>"|?*]/.test(segment) ||
    /[. ]$/.test(segment) ||
    /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(segment)
  );
}

/** Kinds an agent reads: text and Markdown, PDF, Word, images, HTML mockups, CSV and JSON. */
const READ = /\.(md|markdown|txt|text|pdf|docx|png|jpe?g|webp|gif|svg|html?|csv|json)$/i;

export const isReadKind = (path: string) => READ.test(path);

/** Names never brought in: a repository's history, installed packages, and hidden files. */
export function skippedName(segment: string): boolean {
  return segment === 'node_modules' || segment.startsWith('.');
}
