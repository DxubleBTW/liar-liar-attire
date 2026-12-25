/** Small text and number helpers for the first page. */

export interface Letter { says: string; fib?: string }

/** What a reader sees as one letter. An emoji can be many characters long. */
const seen = (text: string): string[] => [...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(text)].map((s) => s.segment);

/** Splits a title into words of letters and marks the letters that arrive wrong. */
export function letters(title: string, fib: string): Letter[][] {
  const wrong = seen(fib), right = seen(title);
  if (right.length !== wrong.length) throw new Error(`"${fib}" and "${title}" need the same length`);
  const words: Letter[][] = [[]];
  right.forEach((says, i) => {
    if (says === " ") words.push([]);
    else words.at(-1)!.push(wrong[i] === says ? { says } : { says, fib: wrong[i]! });
  });
  return words;
}

/** Shares out of 100 that add up to exactly 100. A count above zero never becomes zero. */
export function inHundred(counts: readonly number[]): number[] {
  const all = counts.reduce((sum, n) => sum + n, 0);
  const exact = counts.map((n) => (n / all) * 100);
  const shares = exact.map((v, i) => (counts[i]! > 0 ? Math.max(1, Math.floor(v)) : 0));
  const order = exact.map((v, i) => ({ i, rest: v - shares[i]! })).sort((a, b) => b.rest - a.rest);
  for (let left = 100 - shares.reduce((a, b) => a + b, 0), k = 0; left !== 0; left -= Math.sign(left), k++) {
    const { i } = left > 0 ? order[k % order.length]! : order.at(-1 - (k % order.length))!;
    shares[i]! += Math.sign(left);
  }
  return shares;
}
