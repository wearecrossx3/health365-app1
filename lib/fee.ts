// Health365's suggested minimum consultation fee for dietitians.
export const SUGGESTED_MIN_FEE = 1000;

// The lowest rupee amount written in a fee ("₹500–800" → 500). null when there is no number.
export function lowestFee(fee: string | number | undefined | null): number | null {
  const nums = String(fee ?? "").replace(/,/g, "").match(/\d+(\.\d+)?/g);
  if (!nums) return null;
  return Math.min(...nums.map(Number));
}

export function feeBelowSuggested(fee: string | number | undefined | null): boolean {
  const n = lowestFee(fee);
  return n !== null && n > 0 && n < SUGGESTED_MIN_FEE;
}
