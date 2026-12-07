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

export async function readPDF(file: File): Promise<string[]> {
  const loading = await openPDF(file);
  try {
    const pdf = await loading.promise;
    if (pdf.numPages > 24)
      throw new Error(`This PDF has ${pdf.numPages} pages. Export the chapter you need as a PDF of 24 pages or fewer, then add it here.`);
    const pages: string[] = [];
    let length = 0;
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await pdf.getPage(index);
      const content = await page.getTextContent();
      // PDF.js supplies spaces in the text itself. Adjacent items can be parts of one word.
      const text = pdfTextRuns(content).map(runText).join('').trim();
      length += text.length;
      if (length > 60000) throw new Error('Choose a document with 60,000 characters or fewer.');
      pages.push(text);
      page.cleanup();
    }
    return pages;
  } catch (error) {
    if (error instanceof Error && error.name === 'PasswordException') throw new Error('Unlock the PDF before adding it.');
    throw error;
  } finally { await loading.destroy(); }
}
