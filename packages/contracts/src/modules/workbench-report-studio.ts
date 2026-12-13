import { z } from 'zod';
import { reportInput, reportSendBody } from './workbench-report.ts';

/**
 * What only the studio's page adds to the two report doors (C9): what its own server cannot see
 * (the browser, the screen, the page, the studio's last errors) when drafting, and the detail lines
 * the person removed when sending. Both are cleaned or checked by the server like everything else.
 */
/** `GET`: whether reports can go (the home is on, the studio is local) and where ideas go. */
export const reportStudioApi = '/api/report';
/** `POST { id }`: the sheet closed without Send; its draft file is deleted. */
export const reportDiscardApi = '/api/report/discard';
export const reportStudioReply = z.object({
  on: z.boolean(),
  discussions: z.string().nullable(),
});
export type ReportStudioReply = z.infer<typeof reportStudioReply>;

export const reportStudioError = z.object({
  code: z.string().max(80),
  message: z.string().max(2000),
  stack: z.string().max(8000).optional(),
});
export type ReportStudioError = z.infer<typeof reportStudioError>;

export const reportStudioDraftBody = reportInput.extend({
  client: z
    .object({
      browser: z.string().max(2000),
      screen: z.string().max(40),
      language: z.string().max(40),
      page: z.string().max(80),
      level: z.string().max(40).optional(),
      errors: z.array(reportStudioError).max(20).default([]),
    })
    .optional(),
  /** Detail keys the person took out: the saved draft never holds them. */
  removed: z.array(z.string().max(40)).max(40).default([]),
  /** The sheet's previous draft, deleted when this one is saved: a sheet keeps one file. */
  replaces: z.string().max(64).optional(),
});
export type ReportStudioDraftBody = z.infer<typeof reportStudioDraftBody>;

/** The keys of the detail lines the person took out: they only ever shrink the report. */
export const reportStudioSendBody = reportSendBody.extend({
  removed: z.array(z.string().max(40)).max(40).default([]),
});
export type ReportStudioSendBody = z.infer<typeof reportStudioSendBody>;
