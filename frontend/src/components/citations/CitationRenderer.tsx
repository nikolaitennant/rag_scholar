import React, { Fragment, useCallback, useEffect, useId, useRef, useState } from 'react';
import { FileText, X } from 'lucide-react';
import type { Citation } from '../../types';
import { apiService, hostedWorkspace } from '../../services/api';
import { locateQuote, quoteContext } from '../../services/citedPassage';
import { openStudyReading } from '../../services/studyWorkspace';
import { PageFacsimile } from '../ReaderPage';
import { groupCitations } from './groupCitations';
import './CitationRenderer.css';

export function SourceDetails({ citation, close, expanded = false }: { citation: Citation; close: () => void; expanded?: boolean }) {
  const [context, setContext] = useState<ReturnType<typeof quoteContext> | null>(null);
  const [original, setOriginal] = useState('');
  const [reader, setReader] = useState('');
  const [pdf, setPdf] = useState<Blob | null>(null);
  const [showPage, setShowPage] = useState(expanded);
  const [pageError, setPageError] = useState(false);
  const [citedLine, setCitedLine] = useState<number | null>(null);
  const pageView = useRef<HTMLDivElement>(null);
  const pageId = useId();
  const onPageError = useCallback(() => setPageError(true), []);
  useEffect(() => {
    const view = pageView.current;
    if (!view || !showPage || citedLine === null) return;
    const y = citedLine * view.scrollHeight;
    if (y < view.scrollTop || y > view.scrollTop + view.clientHeight - 24)
      view.scrollTop = Math.max(0, y - view.clientHeight * .4);
  }, [showPage, citedLine]);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!citation.document_id) return;
    let active = true;
    let blobURL = '';
    const sourceId = citation.document_id;
    const request = hostedWorkspace ? openStudyReading(sourceId)
      : apiService.getOriginal(sourceId).then(original => ({ original, pages: [] as string[] }));
    request.then(({ original: blob, pages }) => {
      if (!active) return;
      blobURL = URL.createObjectURL(blob);
      setOriginal(blobURL);
      if (blob.type === 'application/pdf' || citation.document_type?.toLowerCase() === 'pdf' || /\.pdf$/i.test(citation.source)) setPdf(blob);
      if (hostedWorkspace) {
        const page = citation.page || 1;
        const text = pages[page - 1] || '';
        const range = locateQuote(text, citation.preview);
        setContext(range ? quoteContext(text, range) : null);
        const url = '/reader?' + new URLSearchParams({ source: sourceId, page: String(page) });
        setReader(range ? url + '#passage=' + range.start + '-' + range.end : url);
      }
    }).catch(() => { if (active) setError('The original file could not be opened.'); });
    return () => { active = false; if (blobURL) URL.revokeObjectURL(blobURL); };
  }, [citation.document_id, citation.document_type, citation.source, citation.page, citation.preview]);

  const page = citation.page_label || citation.page;
  const showSurroundingText = !showPage || !pdf || pageError;
  return <>
      <header>
        <div className="study-source-heading">
          <FileText size={20} aria-hidden="true" />
          <div><strong>{citation.source}</strong>{page && <span>Page {page}</span>}</div>
        </div>
        <button type="button" className="study-source-close" aria-label="Close source" onClick={close}><X size={20} /></button>
      </header>
      <div className="study-source-body">
        <div className="study-source-excerpt">
          <h2>Cited passage</h2>
          <blockquote>{context ? <>
            {showSurroundingText && context.before}<mark>{context.match}</mark>{showSurroundingText && context.after}
          </> : citation.preview}</blockquote>
          {original && <footer>
            {pdf && !pageError && <button type="button" aria-expanded={showPage} aria-controls={pageId} onClick={() => setShowPage(!showPage)}>
              {showPage ? 'Hide PDF page' : 'View PDF page ' + (citation.page || 1)}
            </button>}
            {reader && <a href={reader} target="_blank" rel="noreferrer">Read in context</a>}
            <a target="_blank" rel="noreferrer" href={original + (pdf && citation.page ? '#page=' + citation.page : '')}>Open original file</a>
          </footer>}
          {!original && citation.document_id && <span role="status">{error || 'Loading original…'}</span>}
          {pageError && <p role="status">Open the original file to view the PDF layout.</p>}
        </div>
        {pdf && !pageError && <div id={pageId} ref={pageView} className="study-source-page" hidden={!showPage}>
          {showPage && <div className="study-source-sheet">
            <PageFacsimile original={pdf} page={citation.page || 1} onError={onPageError} quote={citation.preview} onCitedLine={setCitedLine} />
            {citedLine !== null && <span className="study-source-line" role="img" aria-label="Start of the cited passage" style={{ top: (100 * citedLine) + '%' }} />}
          </div>}
        </div>}
      </div>
  </>;
}

function Source({ citation, compact, inspect }: { citation: Citation; compact: boolean; inspect?: (citation: Citation) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const page = citation.page_label || citation.page;
  const label = citation.source + (page ? ' · p. ' + page : '');
  return <>
    <button type="button" className="study-source-reference" aria-haspopup={inspect ? undefined : 'dialog'} aria-label={label} title={label}
      onClick={() => { if (inspect) inspect(citation); else { setOpen(true); dialog.current?.showModal(); } }}>
      {compact ? '[' + citation.id + ']' : <><FileText size={13} aria-hidden="true" />{citation.source}
        {page && <span className="study-reference-page">p. {page}</span>}</>}
    </button>
    {!inspect && <dialog ref={dialog} aria-label={'Source passage from ' + citation.source} className="study-source-dialog"
      onClose={() => setOpen(false)}>{open && <SourceDetails citation={citation} close={() => dialog.current?.close()} />}</dialog>}
  </>;
}

function format(text: string) {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('`') && part.endsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>;
    if (part.startsWith('*') && part.endsWith('*')) return <em key={i}>{part.slice(1, -1)}</em>;
    return part;
  });
}

export function CitationRenderer({ content, citations, onCitation, inspect }: { content: string; citations: Citation[]; messageIndex: number; onCitation?: (citation: Citation) => void; inspect?: (citation: Citation) => void }) {
  const { processedText, citationGroups } = groupCitations(content, citations);
  let end = 0;
  const body = citationGroups.map((group, i) => {
    const preceding = processedText.slice(end, group.startIndex);
    end = group.endIndex;
    return <Fragment key={i}>{format(preceding)}{group.citations.map((citation, j) =>
      <Fragment key={j}>{j > 0 && ', '}{onCitation ? <button type="button" className="passage-source-link" onClick={() => onCitation(citation)}>
        {citation.source}{citation.page ? ' · p. ' + citation.page : ''}
      </button> : <Source inspect={inspect} citation={citation} compact={j > 0 && group.citations.slice(0, j).some(other => other.document_id === citation.document_id && other.page === citation.page)}/>}</Fragment>)}</Fragment>;
  });
  return <div className="citation-content whitespace-pre-wrap">{body}{format(processedText.slice(end))}</div>;
}
