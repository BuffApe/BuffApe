// Where fresh turns' answers are kept: beside the chats, in `.ape/fresh/` (never in git). One small
// file per planning step's review and one for the latest critique, replaced atomically.
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type FreshCritique,
  type FreshReview,
  freshCritiqueSchema,
  freshReviewSchema,
  REVIEW_STEPS,
  type ReviewStep,
} from '@buffcore/contracts/workbench';
import { z } from 'zod';
import { plainPath } from './store.ts';

const critiquedSchema = z.array(z.string().max(4000)).max(500);

export class FreshStore {
  private readonly root: string;
  constructor(root: string) {
    this.root = root;
  }

  private file(name: string): string {
    const ape = plainPath(join(this.root, '.ape'));
    const folder = plainPath(join(ape, 'fresh'));
    return plainPath(join(folder, `${name}.json`));
  }

  private read<T>(name: string, schema: z.ZodType<T>): T | undefined {
    try {
      const parsed = schema.safeParse(JSON.parse(readFileSync(this.file(name), 'utf8')));
      return parsed.success ? parsed.data : undefined;
    } catch {
      return undefined;
    }
  }

  private write(name: string, record: unknown): void {
    const file = this.file(name);
    mkdirSync(join(file, '..'), { recursive: true, mode: 0o700 });
    const temp = plainPath(`${file}.${randomUUID()}.tmp`);
    writeFileSync(temp, JSON.stringify(record), { mode: 0o600 });
    renameSync(temp, file);
  }

  review(step: ReviewStep): FreshReview | undefined {
    return this.read(`review-${step}`, freshReviewSchema);
  }
  saveReview(step: ReviewStep, review: FreshReview): void {
    this.write(`review-${step}`, freshReviewSchema.parse(review));
  }
  critique(): FreshCritique | undefined {
    return this.read('critique', freshCritiqueSchema);
  }
  saveCritique(critique: FreshCritique): void {
    this.write('critique', freshCritiqueSchema.parse(critique));
  }
  /** A studio that died left turns marked running: none runs now, so they failed. */
  recover(): void {
    for (const step of REVIEW_STEPS) {
      const review = this.review(step);
      if (review?.state === 'running') this.saveReview(step, { ...review, state: 'failed' });
    }
    const critique = this.critique();
    if (critique?.state === 'running') this.saveCritique({ ...critique, state: 'failed' });
  }
  /** Every report already critiqued, as `<checkout>|<report>`: none runs twice. */
  critiqued(key: string): boolean {
    return this.read('critiqued', critiquedSchema)?.includes(key) ?? false;
  }
  markCritiqued(key: string): void {
    const known = this.read('critiqued', critiquedSchema) ?? [];
    this.write('critiqued', [...known.filter((item) => item !== key), key].slice(-500));
  }
}
