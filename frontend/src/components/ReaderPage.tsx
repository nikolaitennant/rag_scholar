import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react';
import type { PDFDocumentLoadingTask, RenderTask } from 'pdfjs-dist';
import { citedLineOrigin, openPDF } from '../services/passagePDF';
import { locateQuote, type TextRange } from '../services/citedPassage';
import type { ReaderSource } from '../services/passageLibrary';

export type Passage = { sourceId: string; page: number; quote: string; range?: TextRange };

const report =
  'https://www.nasa.gov/news-release/nasas-ingenuity-mars-helicopter-succeeds-in-historic-first-flight/';
const photo = 'https://science.nasa.gov/photojournal/ingenuitys-first-black-and-white-image-from-the-air/';
export const sampleID = 'ingenuity-flight-note';

type FacsimileProps = {
  original: Blob; page: number; onError: () => void;
  quote?: string; onCitedLine?: (fraction: number) => void;
};

export function PageFacsimile({ original, page, onError, quote, onCitedLine }: FacsimileProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [file, setFile] = useState<PDFDocumentLoadingTask | null>(null);
  useEffect(() => {
    let current = true;
    let loading: PDFDocumentLoadingTask | undefined;
    setFile(null);
    openPDF(original)
      .then(async (task) => {
        loading = task;
        try {
          await task.promise;
          if (current) setFile(task);
        } finally {
          if (!current) await task.destroy();
        }
      })
      .catch(() => {
        if (current) onError();
      });
    return () => {
      current = false;
      if (loading) void loading.destroy().catch(() => {});
    };
  }, [original, onError]);
  useEffect(() => {
    if (!file || !canvas.current) return;
    let current = true;
    let render: RenderTask | undefined;
    const element = canvas.current;
    const draw = async () => {
      const pdf = await file.promise;
      if (!current) return;
      const sheet = await pdf.getPage(page);
      if (!current) return;
      const base = sheet.getViewport({ scale: 1 });
      const width = Math.min(
        1500,
        Math.max(640, (element.clientWidth || 600) * Math.min(devicePixelRatio, 2)),
      );
      const viewport = sheet.getViewport({ scale: width / base.width });
      element.width = Math.ceil(viewport.width);
      element.height = Math.ceil(viewport.height);
      const context = element.getContext('2d');
      if (!context) throw new Error('Canvas is unavailable');
      render = sheet.render({ canvasContext: context, viewport });
      await render.promise;
      if (current && quote && onCitedLine) {
        // The original page is also usable when its text has no unique match.
        const text = await sheet.getTextContent().catch(() => null);
        const origin = text && citedLineOrigin(text, quote);
        if (current && origin) {
          const [, y] = viewport.convertToViewportPoint(...origin);
          if (y >= 0 && y <= viewport.height) onCitedLine(y / viewport.height);
        }
      }
    };
    draw().catch(() => {
      if (current) onError();
    });
    return () => {
      current = false;
      render?.cancel();
    };
  }, [file, page, onError, quote, onCitedLine]);
  return (
    <canvas ref={canvas} role="img" aria-label={'Original PDF, page ' + page} className="passage-canvas" />
  );
}

type PageProps = {
  source: ReaderSource;
  page: number;
  setPage: (n: number) => void;
  textMode: boolean;
  setTextMode: (mode: boolean) => void;
  answer?: Passage | null;
};
export function ReaderPage({ source, page, setPage, textMode, setTextMode, answer }: PageProps) {
  const [url, setUrl] = useState('');
  const onRenderError = React.useCallback(() => setTextMode(true), [setTextMode]);
  useEffect(() => {
    if (!source.original) {
      setUrl('');
      return;
    }
    const next = URL.createObjectURL(source.original);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [source.original]);
  const sample = source.id === sampleID;
  const pdf = source.mime === 'application/pdf';
  const body = source.pages[page - 1] || '';
  const match = answer?.sourceId === source.id && answer.page === page
    ? answer.range ?? locateQuote(body, answer.quote) : null;
  return (
    <section className="passage-document" id="reading-page" tabIndex={-1} aria-label="Document page">
      <div className="reader-toolbar" role="group" aria-label="Page controls">
        {answer?.sourceId === source.id && answer.page === page && (
          <strong className="reader-source-name" title={source.name}>{source.name}</strong>
        )}
        {pdf ? (
          <div className="reader-pages">
            <button aria-label="Previous page" disabled={page <= (source.firstPage || 1)} onClick={() => setPage(page - 1)}>
              <ChevronLeft size={15} />
            </button>
            <span>
              Page {page} of {source.totalPages || source.pages.length}
            </span>
            <button
              aria-label="Next page"
              disabled={page >= source.pages.length}
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight size={15} />
            </button>
          </div>
        ) : (
          <span>{sample ? 'NASA · Mission note' : 'Source text'}</span>
        )}
        <div className="reader-view-actions">
          {pdf && (
            <button aria-pressed={textMode} onClick={() => setTextMode(!textMode)}>
              {textMode ? 'View PDF' : 'Read as text'}
            </button>
          )}
          {(sample || url) && (
            <a
              href={sample ? report : url + (pdf ? '#page=' + page : '')}
              aria-label={sample ? 'Open NASA’s report' : 'Open original file'}
              target="_blank"
              rel="noreferrer"
            >
              Original <ArrowUpRight size={14} />
            </a>
          )}
        </div>
      </div>
      {pdf && !textMode && source.original ? (
        <PageFacsimile original={source.original} page={page} onError={onRenderError} />
      ) : (
        <div className={'reader-sheet' + (sample ? ' reader-sample' : '')}>
          {sample && (
            <figure className="reader-flight-photo">
              <img
                src="/examples/ingenuity-shadow.jpg"
                width="640"
                height="480"
                alt="The shadow of Ingenuity on Martian soil, taken by its navigation camera in flight."
              />
              <figcaption>
                <span>First flight · Navigation camera</span>
                <a href={photo} target="_blank" rel="noreferrer">
                  NASA/JPL-Caltech ↗
                </a>
              </figcaption>
            </figure>
          )}
          <div className="reader-page-text">
            {match ? (
              <>
                {body.slice(0, match.start)}
                <mark>{body.slice(match.start, match.end)}</mark>
                {body.slice(match.end)}
              </>
            ) : (
              body || 'This page has no text layer.'
            )}
          </div>
        </div>
      )}
    </section>
  );
}
