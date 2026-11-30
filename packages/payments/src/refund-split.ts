/** Exact minor-unit shares, capped at each weight; rounding goes to the largest weight first.
 * Callers order equal weights by provider line ID, so source page order cannot change the split.
 */
export function refundSplit(amount: number, weights: readonly number[]): number[] {
  const total = weights.reduce((sum, weight) => sum + BigInt(weight), 0n);
  if (total === 0n) return weights.map(() => 0);
  const capped = BigInt(Math.max(0, amount)) < total ? BigInt(Math.max(0, amount)) : total;
  const shares = weights.map((weight) => Number((capped * BigInt(weight)) / total));
  let remaining = Number(capped) - shares.reduce((sum, share) => sum + share, 0);
  const largest = weights
    .map((weight, index) => ({ weight, index }))
    .sort((a, b) => b.weight - a.weight || a.index - b.index);
  for (const { weight, index } of largest) {
    const extra = Math.min(remaining, weight - (shares[index] ?? 0));
    shares[index] = (shares[index] ?? 0) + extra;
    remaining -= extra;
  }
  return shares;
}
