// The seams: how a product or another piece extends content from its own code, without editing a
// piece's package. Added fields (`recordFields`) and new kinds (`recordKind`, `recordPages`) are
// records'; blocks (`addBlocks`, `blockRenderers`) are blocks' and the renderer's. These add the
// rest: a record's events, a check before publish, a window on a live record, places in the frame
// and page templates.
export { type RecordEvents, recordEvent } from './events.ts';
export {
  type GatedRecord,
  type GateTarget,
  nextChange,
  type PageGate,
  type PageWindow,
  pageGates,
  type Shown,
  shownAt,
} from './gates.ts';
export {
  checkPart,
  type FramePart,
  frameParts,
  type PartPage,
  type PartWords,
  partMarkup,
  placedParts,
  placePart,
} from './places.ts';
export {
  type PublishCheck,
  type PublishCheckInput,
  publishChecks,
  publishRefused,
  runPublishChecks,
} from './publish-check.ts';
export {
  checkTemplate,
  createFromTemplate,
  type PageTemplate,
  pageTemplates,
  templatesFor,
  templateUnknown,
} from './templates.ts';
