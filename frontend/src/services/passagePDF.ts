import type { TextContent, TextItem } from 'pdfjs-dist/types/src/display/api';
import { locateQuote } from './citedPassage';

function pdfTextRuns(content: TextContent) {
  return content.items.flatMap(item => 'str' in item ? [item] : []);
}

function runText(run: TextItem) {
  return run.str + (run.hasEOL ? '\n' : '');
}

export function citedLineOrigin(content: TextContent, quote: string): [number, number] | null {
  const runs = pdfTextRuns(content);
  const range = locateQuote(runs.map(runText).join(''), quote);
  if (!range) return null;
  let offset = 0;
  for (const run of runs) {
    if (run.str.trim() && offset < range.end && offset + run.str.length > range.start)
      return [run.transform[4], run.transform[5]];
    offset += runText(run).length;
  }
  return null;
}

export async function openPDF(file: Blob) {
  const library = new URL('/reader-engine/pdf.min.mjs', window.location.origin).href;
  const pdfjs: typeof import('pdfjs-dist') = await import(/* @vite-ignore */ library);
  pdfjs.GlobalWorkerOptions.workerSrc = '/reader-engine/pdf.worker.min.mjs';
  return pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false, useSystemFonts: true });
}

export class ChoosePDFPages extends Error {
  constructor(public total: number, message: string) { super(message); }
}
export type ChapterRange = { first: number; last: number };

export async function readPDF(file: File, range?: ChapterRange) {
  const loading = await openPDF(file);
  try {
    const pdf = await loading.promise;
    const total = pdf.numPages;
    const first = range?.first ?? 1, last = range?.last ?? total;
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first < 1 || last > total ||
        last < first || last - first >= 24 || first > 60000)
      throw new ChoosePDFPages(total, 'Choose up to 24 consecutive pages to study.');
    // Keep physical PDF positions in the text wire format, including for older readers.
    const pages: string[] = Array(first - 1).fill('');
    let bytes = first - 1;
    const encoder = new TextEncoder();
    for (let index = first; index <= last; index++) {
      const page = await pdf.getPage(index);
      const content = await page.getTextContent();
      // PDF.js supplies spaces in the text itself. Adjacent items can be parts of one word.
      const text = pdfTextRuns(content).map(runText).join('').replace(/\f/g, '\n').trim();
      bytes += encoder.encode(text).length + (index > first ? 1 : 0);
      if (bytes > 60000) throw new ChoosePDFPages(total, 'This selection contains too much text. Choose fewer pages.');
      pages.push(text);
      page.cleanup();
    }
    return { pages, first, total };
  } catch (error) {
    if (error instanceof Error && error.name === 'PasswordException') throw new Error('Unlock the PDF before adding it.');
    throw error;
  } finally { await loading.destroy(); }
}
