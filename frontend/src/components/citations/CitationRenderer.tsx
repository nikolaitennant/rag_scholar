import React, { Fragment, useEffect, useRef, useState } from 'react';
import type { Citation } from '../../types';
import { apiService, hostedWorkspace } from '../../services/api';
import { groupCitations } from './groupCitations';

function Source({ citation, compact }: { citation: Citation; compact: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [original, setOriginal] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open || !citation.document_id) return;
    let active = true;
    let blobURL = '';
    apiService.getOriginal(citation.document_id).then(blob => {
      if (!active) return;
      blobURL = URL.createObjectURL(blob);
      setOriginal(blobURL);
    }).catch(() => { if (active) setError('The original file could not be opened.'); });
    return () => { active = false; if (blobURL) URL.revokeObjectURL(blobURL); };
  }, [open, citation.document_id]);

  const label = citation.source + (citation.page_label || citation.page ? ' · p. ' + (citation.page_label || citation.page) : '');
  return <>
    <button type="button" className="underline decoration-dotted underline-offset-4 text-sm font-medium"
      aria-haspopup="dialog" aria-label={label} title={label}
      onClick={() => { setOpen(true); dialog.current?.showModal(); }}>{compact ? '[' + citation.id + ']' : label}</button>
    <dialog ref={dialog} aria-label={'Source passage from ' + citation.source}
      className="rounded-xl p-6 w-[min(90vw,36rem)] bg-white text-gray-900 backdrop:bg-black/60"
      onClose={() => { setOpen(false); setOriginal(''); setError(''); }}>
      <div className="flex items-start gap-5 justify-between">
        <strong>{label}</strong>
        <button type="button" aria-label="Close source" onClick={() => dialog.current?.close()}>Close</button>
      </div>
      <blockquote className="my-5 border-l-2 pl-4 whitespace-pre-wrap">{citation.preview}</blockquote>
      {original && <a className="underline" target="_blank" rel="noreferrer"
        href={original + (citation.page && citation.document_type?.toLowerCase() === 'pdf' ? '#page=' + citation.page : '')}>Open original file</a>}
      {hostedWorkspace && original && citation.document_id && <a className="block mt-3 underline" target="_blank" rel="noreferrer"
        href={'/reader?' + new URLSearchParams({source: citation.document_id, page: String(citation.page || 1)})}>Read in the document reader</a>}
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
