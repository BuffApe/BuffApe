import { describe, expect, it } from 'vitest';
import { pageOf } from './page.ts';

const rows = [{ id: 'c' }, { id: 'b' }, { id: 'a' }];

describe('pageOf', () => {
  it('keeps the first `limit` rows and names the last one’s ID as the next cursor', () => {
    expect(pageOf(rows, 2)).toEqual({ items: [{ id: 'c' }, { id: 'b' }], nextCursor: 'b' });
  });

  it('has no next cursor when the rows fit the limit, or are fewer', () => {
    expect(pageOf(rows, 3)).toEqual({ items: rows, nextCursor: null });
    expect(pageOf(rows, 10)).toEqual({ items: rows, nextCursor: null });
    expect(pageOf([], 5)).toEqual({ items: [], nextCursor: null });
  });

  it('reads the cursor with the function it is given', () => {
    const named = [
      { at: 'x', n: 1 },
      { at: 'y', n: 2 },
    ];
    expect(pageOf(named, 1, (row) => `${row.at}|${row.n}`).nextCursor).toBe('x|1');
  });
});
