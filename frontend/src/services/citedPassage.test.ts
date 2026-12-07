import { expect, test } from 'vitest';
import { locateQuote, selectionFromFragment } from './citedPassage';

test('opens a verbatim quotation across PDF line breaks without treating punctuation as a pattern', () => {
  const page = '📖 Forecast.\nObserved [p = .05] on\n  day seven. Source notes.';
  const quote = '[p = .05] on day seven.';
  const range = locateQuote(page, quote);
  expect(range).not.toBeNull();
  expect(page.slice(range!.start, range!.end)).toBe('[p = .05] on\n  day seven.');
  expect(selectionFromFragment('#passage=' + range!.start + '-' + range!.end, page)).toEqual(range);
});

test('leaves a page unmarked for missing, repeated and overlapping quotations', () => {
  expect(locateQuote('Two. Two.', 'Two.')).toBeNull();
  expect(locateQuote('aaaa', 'aaa')).toBeNull();
  expect(locateQuote('Missing a value', 'found')).toBeNull();
  expect(locateQuote('Text', '  ')).toBeNull();
});

test('only restores a non-empty range within the requested page', () => {
  expect(selectionFromFragment('#passage=0-4', 'text')).toEqual({ start: 0, end: 4 });
  for (const fragment of ['', '#passage=2-2', '#passage=4-0', '#passage=0-5', '#passage=-2-4', '#passage=0-3x']) {
    expect(selectionFromFragment(fragment, 'text')).toBeNull();
  }
});
