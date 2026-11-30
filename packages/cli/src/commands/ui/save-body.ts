import { z } from 'zod';

export const savePath = z
  .string()
  .min(1)
  .max(2000)
  .refine(
    (file) =>
      !/[\\\p{Cc}:]/u.test(file) &&
      !file.startsWith('/') &&
      !file.split('/').some((part) => ['.', '..', '.git', '.ape', ''].includes(part)),
  );

export const saveBody = z.strictObject({
  step: z.enum([
    'brief',
    'plan',
    'journeys',
    'structure',
    'brand',
    'prototype',
    'build',
    'release',
  ]),
  files: z.array(savePath).optional(),
  /** A Build save targets its change checkout. A prototype save still targets the product. */
  change: z
    .string()
    .regex(/^C-\d{3,}$/)
    .optional(),
  fingerprint: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
});
export type SaveBody =
  | z.infer<typeof saveBody>
  | { step: 'level' | 'prototype-approval' | 'places-approval' };

export const reviewedStep = (step: SaveBody['step']) =>
  !['level', 'prototype-approval', 'places-approval'].includes(step);
