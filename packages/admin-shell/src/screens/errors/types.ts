import type { ERROR_STATUSES, ErrorEventRow, ErrorGroupRow } from '@buffcore/contracts/errors';
import type { z } from 'zod';

export type Group = ErrorGroupRow;
export type Occurrence = z.infer<typeof ErrorEventRow>;
export type ErrorStatus = (typeof ERROR_STATUSES)[number];
