// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { refundSplit } from './refund-split.ts';

describe('minor-unit refund allocation', () => {
  it('allocates pro rata and gives rounding to the largest line, even when it is last', () => {
    expect(refundSplit(101, [100, 300])).toEqual([25, 76]);
    expect(refundSplit(2, [1, 2, 3])).toEqual([0, 0, 2]);
  });
  it('caps every line, resolves equal weights by their stable order, and handles zero', () => {
    expect(refundSplit(100, [10, 20, 0])).toEqual([10, 20, 0]);
    expect(refundSplit(2, [1, 1, 1])).toEqual([1, 1, 0]);
    expect(refundSplit(-1, [1, 2])).toEqual([0, 0]);
    expect(refundSplit(1, [])).toEqual([]);
    expect(refundSplit(1, [0])).toEqual([0]);
  });
  it('keeps large monetary products exact', () => {
    expect(refundSplit(200_000_001, [200_000_000, 200_000_000])).toEqual([
      100_000_001, 100_000_000,
    ]);
  });
  it('always adds up exactly to the refunded amount, capped at the lines, never above a line (BC-D40)', () => {
    // A small deterministic generator: the same cases every run, no flaky randomness.
    let seed = 40;
    const next = (max: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % max;
    };
    for (let run = 0; run < 2000; run++) {
      const weights = Array.from({ length: 1 + next(6) }, () => next(5000));
      const total = weights.reduce((sum, weight) => sum + weight, 0);
      const amount = next(total + 500);
      const shares = refundSplit(amount, weights);
      const sum = shares.reduce((acc, share) => acc + share, 0);
      expect(sum).toBe(Math.min(amount, total));
      shares.forEach((share, index) => {
        expect(share).toBeGreaterThanOrEqual(0);
        expect(share).toBeLessThanOrEqual(weights[index] ?? 0);
      });
    }
  });
});
