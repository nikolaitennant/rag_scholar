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

export function quoteContext(page: string, range: TextRange) {
  // Keep the matched span intact, even when a PDF has different whitespace from the model.
  const left = page.slice(0, range.start);
  const right = page.slice(range.end);
  const before = left.length <= 125 ? left : '…' + left.slice(-125).replace(/^\S*\s*/u, '');
  const after = right.length <= 125 ? right : right.slice(0, 125).replace(/\s+\S*$/u, '') + '…';
  return { before, match: page.slice(range.start, range.end), after };
}
