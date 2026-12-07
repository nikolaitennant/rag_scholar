import React, { useEffect, useRef, useState } from 'react';
import { ChoosePDFPages } from '../services/passagePDF';
import { importSource, type ReaderSource } from '../services/passageLibrary';

export function searchablePages(source: ReaderSource) {
  const first = source.firstPage || 1;
  const missing = source.pages.flatMap((text, i) => i + 1 >= first && !text.trim() ? [i + 1] : []);
  const count = source.pages.length - first + 1 - missing.length;
  if (!count) return 'These pages have no searchable text. You can still read the original PDF.';
  return count + (count === 1 ? ' searchable page' : ' searchable pages') +
    (missing.length ? '. Image-only or blank pages: ' + missing.join(', ') + '.' : '.');
}

type Selection = { file: File; total: number; message: string; initial?: ReaderSource;
  finish: (value: ReaderSource | null) => void };
export function useReadingImport() {
  const [selection, setSelection] = useState<Selection | null>(null);
  const pending = useRef<Selection | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; pending.current?.finish(null); }; }, []);
  const prepare = async (file: File, choosePages = false): Promise<ReaderSource | null> => {
    let total: number, message = '', initial: ReaderSource | undefined;
    try {
      initial = await importSource(file);
      if (!initial.totalPages || (!choosePages && initial.pages.every(text => text.trim()))) return initial;
      total = initial.totalPages;
    } catch (error) {
      if (!(error instanceof ChoosePDFPages)) throw error;
      total = error.total; message = error.message;
    }
    if (!alive.current) return null;
    return new Promise(resolve => {
      pending.current?.finish(null);
      const item: Selection = { file, total, message, initial, finish: resolve };
      pending.current = item; setSelection(item);
    });
  };
  const close = (value: ReaderSource | null) => {
    pending.current?.finish(value); pending.current = null; setSelection(null);
  };
  return { prepare, picker: selection && <Chapter key={selection.file.name} item={selection} close={close} /> };
}

function Chapter({ item, close }: { item: Selection; close: (source: ReaderSource | null) => void }) {
  const [first, setFirst] = useState('1'), [last, setLast] = useState(String(Math.min(24, item.total)));
  const [source, setSource] = useState(item.initial);
  const [error, setError] = useState(''), [loading, setLoading] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    let active = true;
    const a = Number(first), b = Number(last);
    setSource(undefined); setError(''); setLoading(false);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < a || b > item.total || b - a >= 24) {
      setError('Choose between 1 and 24 consecutive pages inside this PDF.'); return;
    }
    if (item.initial && a === 1 && b === item.total) { setSource(item.initial); return; }
    setLoading(true);
    const timer = setTimeout(() => {
      importSource(item.file, { first: a, last: b }).then(result => { if (active) setSource(result); })
        .catch(err => { if (active) setError(err.message); })
        .finally(() => { if (active) setLoading(false); });
    }, 180);
    return () => { active = false; clearTimeout(timer); };
  }, [first, last, item]);
  return <dialog ref={dialog} className="reading-chapter" aria-labelledby="chapter-heading" onCancel={() => close(null)}>
    <h2 id="chapter-heading">Choose study pages</h2><p>{item.file.name} · {item.total} pages</p>
    <p>{item.message || 'Select pages to study and check their text coverage.'}</p>
    <div className="chapter-range">
      <label>From page<input type="number" min="1" max={item.total} value={first} onChange={e => setFirst(e.target.value)} /></label>
      <label>To page<input type="number" min="1" max={item.total} value={last} onChange={e => setLast(e.target.value)} /></label>
    </div>
    <p role="status">{error || (loading ? 'Checking pages…' : source && (source.pages.length - (source.firstPage || 1) + 1) + ' selected · ' + searchablePages(source))}</p>
    <footer><button type="button" onClick={() => close(null)}>Cancel</button>
      <button type="button" disabled={!source || loading} onClick={() => source && close(source)}>Add selected pages</button></footer>
  </dialog>;
}
