import React, { Fragment, useEffect, useRef, useState } from 'react';
import type { Citation } from '../../types';
import { apiService, hostedWorkspace } from '../../services/api';
import { locateQuote } from '../../services/citedPassage';
import { openStudyReading } from '../../services/studyWorkspace';
import { groupCitations } from './groupCitations';
import './CitationRenderer.css';

function Source({ citation, compact }: { citation: Citation; compact: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [original, setOriginal] = useState('');
  const [reader, setReader] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open || !citation.document_id) return;
    let active = true;
    let blobURL = '';
    const sourceId = citation.document_id;
    const request = hostedWorkspace ? openStudyReading(sourceId)
      : apiService.getOriginal(sourceId).then(original => ({ original, pages: [] as string[] }));
    request.then(({ original: blob, pages }) => {
      if (!active) return;
      blobURL = URL.createObjectURL(blob);
      setOriginal(blobURL);
      if (hostedWorkspace) {
        const page = citation.page || 1;
        const range = locateQuote(pages[page - 1] || '', citation.preview);
        const url = '/reader?' + new URLSearchParams({ source: sourceId, page: String(page) });
        setReader(range ? url + '#passage=' + range.start + '-' + range.end : url);
      }
    }).catch(() => { if (active) setError('The original file could not be opened.'); });
    return () => { active = false; if (blobURL) URL.revokeObjectURL(blobURL); };
  }, [open, citation.document_id, citation.page, citation.preview]);

  const label = citation.source + (citation.page_label || citation.page ? ' · p. ' + (citation.page_label || citation.page) : '');
  return <>
    <button type="button" className="underline decoration-dotted underline-offset-4 text-sm font-medium"
      aria-haspopup="dialog" aria-label={label} title={label}
      onClick={() => { setOpen(true); dialog.current?.showModal(); }}>{compact ? '[' + citation.id + ']' : label}</button>
    <dialog ref={dialog} aria-label={'Source passage from ' + citation.source}
      className="study-source-dialog"
      onClose={() => { setOpen(false); setOriginal(''); setReader(''); setError(''); }}>
      <header>
        <strong>{label}</strong>
        <button type="button" aria-label="Close source" onClick={() => dialog.current?.close()}>Close</button>
      </header>
      <blockquote>{citation.preview}</blockquote>
      {original && <footer>
        {reader && <a href={reader} target="_blank" rel="noreferrer">Read in context</a>}
        <a target="_blank" rel="noreferrer" href={original + (citation.page && citation.document_type?.toLowerCase() === 'pdf' ? '#page=' + citation.page : '')}>Open original file</a>
      </footer>}
      {!original && open && citation.document_id && <span role="status">{error || 'Loading original…'}</span>}
    </dialog>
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

export function CitationRenderer({ content, citations, onCitation }: { content: string; citations: Citation[]; messageIndex: number; onCitation?: (citation: Citation) => void }) {
  const { processedText, citationGroups } = groupCitations(content, citations);
  let end = 0;
  const body = citationGroups.map((group, i) => {
    const preceding = processedText.slice(end, group.startIndex);
    end = group.endIndex;
    return <Fragment key={i}>{format(preceding)}{group.citations.map((citation, j) =>
      <Fragment key={j}>{j > 0 && ', '}{onCitation ? <button type="button" className="passage-source-link" onClick={() => onCitation(citation)}>
        {citation.source}{citation.page ? ' · p. ' + citation.page : ''}
      </button> : <Source citation={citation} compact={j > 0 && group.citations.slice(0, j).some(other => other.document_id === citation.document_id && other.page === citation.page)}/>}</Fragment>)}</Fragment>;
  });
  return <div className="citation-content whitespace-pre-wrap">{body}{format(processedText.slice(end))}</div>;
}
