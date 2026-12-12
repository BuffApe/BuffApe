// The docs as Markdown (CT25): each live doc's `.md` page, `llms.txt`, `llms-full.txt`, and P2's
// copy-page menu beside a doc's title.

export { COPY_CSS, copyMenu, copySource, docsCopySource } from './copy.ts';
export { COPY_SCRIPT } from './copy-script.ts';
export { llmsFull, llmsText, MAX_FULL_BYTES, markdownUrl } from './list.ts';
export {
  docMarkdown,
  fenced,
  MARKDOWN_VERSIONS,
  type MarkdownContext,
  type MarkdownDoc,
  plain,
  plainLine,
  rich,
  urlPart,
} from './markdown.ts';
export { LLMS_FULL_PATH, LLMS_PATH, llmsPages, MD, markdownPage, markdownPages } from './pages.ts';
export {
  type DocAt,
  docAt,
  liveContent,
  markdownContext,
  markdownOf,
  type ReadDoc,
} from './read.ts';
