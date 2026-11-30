import type { OperatorRow } from '@buffcore/contracts/identity';
import type { z } from 'zod';

export type Operator = z.infer<typeof OperatorRow>;
export type Status = Operator['status'];
