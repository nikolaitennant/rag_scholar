export type TextRange = { start: number; end: number };

// PDF line breaks can differ from the spaces in the quotation returned by the reader.
export function locateQuote(page: string, quote: string): TextRange | null {
  if (!quote.trim()) return null;
  const words = quote.trim().split(/\s+/u).map(word => word.replace(/[{}.*+?^$()|[\]\\]/g, '\\$&'));
  const pattern = new RegExp(words.join('\\s+'), 'g');
  const match = pattern.exec(page);
  if (!match) return null;
  // Even overlapping occurrences are ambiguous on the same page.
  pattern.lastIndex = match.index + 1;
  if (pattern.exec(page)) return null;
  return { start: match.index, end: match.index + match[0].length };
}

export function selectionFromFragment(hash: string, page: string): TextRange | null {
  const range = /^#passage=(\d{1,5})-(\d{1,5})$/.exec(hash);
  if (!range) return null;
  const start = Number(range[1]);
  const end = Number(range[2]);
  return start < end && end <= page.length ? { start, end } : null;
}
