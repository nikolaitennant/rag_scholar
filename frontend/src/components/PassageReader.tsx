import { searchablePages, useReadingImport } from './PDFChapterPicker';
import React, { FormEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDownRight, ArrowRight, BookOpen, ChevronRight, ClipboardList, FileText, LibraryBig, Moon, Plus, Sun } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { useUser } from '../contexts/UserContext';
import { eraseReaderAccount, loadLibrary, ReaderSource, removeSource, saveSource } from '../services/passageLibrary';
import { LoginPage } from './LoginPage';
import { Passage, ReaderPage, sampleID } from './ReaderPage';
import './PassageReader.css';

import { cloudStudyAnswer } from '../services/cloudStudyChat';
import { selectionFromFragment } from '../services/citedPassage';
import { CitationRenderer } from './citations/CitationRenderer';
import type { Citation } from '../types';
type Turn = { question: string; content: string; citations: Citation[] };
const questionHint = 'How long did Ingenuity’s first flight last?';

export function PassageReader() {
  const { user, login, signUp, resetPassword, logout } = useUser();
  const userId = user?.uid;
  const { theme, setThemeMode } = useTheme();
  const [account, setAccount] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [password, setPassword] = useState('');
  const [accountNotice, setAccountNotice] = useState('');
  const [sources, setSources] = useState<ReaderSource[]>([]);
  const [selection, setSelection] = useState(sampleID);
  const [question, setQuestion] = useState('');
  const [threads, setThreads] = useState<Record<string, Turn[]>>({});
  const [across, setAcross] = useState(false);
  const [turnIndex, setTurnIndex] = useState(0);
  const [pending, setPending] = useState('');
  const [previewID, setPreviewID] = useState(sampleID);
  const [page, setPage] = useState(1);
  const [marked, setMarked] = useState<Passage | null>(null);
  const [textMode, setTextMode] = useState(false);
  const [notice, setNotice] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [synced, setSynced] = useState(false);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const previousOwner = useRef<string | undefined>(undefined);
  const focusTarget = useRef<{ sourceId: string; page: number } | null>(null);
  const saveAfterLogin = useRef<ReaderSource | null>(null);
  const ownerRef = useRef(user?.uid);
  ownerRef.current = user?.uid;
  const pickRef = useRef<HTMLInputElement>(null);
  const source = sources.find(s => s.id === selection);
  const personal = sources.filter(s => s.id !== sampleID);
  const searchAcross = across && source?.id !== sampleID && personal.length > 1;
  const threadKey = searchAcross ? 'open-documents' : selection;
  const turns = threads[threadKey] || [];
  const turn = turns[turnIndex];
  const shown = sources.find(s => s.id === previewID) || source;
  const shownId = shown?.id;
  const scope = searchAcross ? personal : source ? [source] : [];
  function citationPassage(c?: Citation): Passage | null {
    if (!c?.document_id) return null;
    return { sourceId: c.document_id, page: c.page || 1, quote: c.preview };
  }

  useLayoutEffect(() => {
    const target = focusTarget.current;
    if (!target || target.sourceId !== shownId || target.page !== page) return;
    const sheet = document.getElementById('reading-page');
    if (!sheet) return;
    focusTarget.current = null;
    sheet.focus({ preventScroll: true });
    const mark = sheet.querySelector('mark');
    if (mark) mark.scrollIntoView({ block: 'center' });
    else sheet.scrollIntoView({ block: 'start' });
  }, [shownId, page, marked, textMode]);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/examples/ingenuity-flight-note.md', { signal: controller.signal }).then(async response => {
      if (!response.ok || response.headers.get('content-type')?.includes('text/html')) throw new Error();
      const raw = await response.text();
      const pages = [raw.split('\n\n').slice(1,3).join('\n\n')];
      setSources(current => [{ id: sampleID, name: 'Ingenuity’s first flight', mime: 'text/markdown', pages }, ...current.filter(s => s.id !== sampleID)]);
    }).catch(() => { if (!controller.signal.aborted) setNotice('The sample could not load. You can still open your own document.'); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    let current = true;
    setSynced(false);
    const switchedAccount = !!previousOwner.current && previousOwner.current !== userId;
    previousOwner.current = userId;
    focusTarget.current = null;
    setSources(previous => previous.filter(s => switchedAccount ? s.id === sampleID : !s.slot));
    if (switchedAccount) {
      setSelection(sampleID); saveAfterLogin.current = null; setQuestion('');
      setPassword(''); setDeletingAccount(false);
    }
    setThreads({}); setTurnIndex(0); setPending(''); setAcross(false); setNotice('');
    if (switchedAccount) { setPreviewID(sampleID); setPage(1); setTextMode(false); setMarked(null); }
    if (userId) loadLibrary(userId).then(async saved => {
      if (!current) return;
      setSources(previous => [...previous.filter(s => !saved.some(item => item.id === s.id)), ...saved]); setSynced(true);
      const url = new URLSearchParams(window.location.search);
      const requested = saved.find(file => file.id === url.get('source'));
      if (requested) {
        setSelection(requested.id);
        setPreviewID(requested.id);
        const requestedPage = Number(url.get('page'));
        const page = Number.isInteger(requestedPage) ? Math.max(requested.firstPage || 1, Math.min(requested.pages.length, requestedPage)) : requested.firstPage || 1;
        const text = requested.pages[page - 1] || '';
        const range = requestedPage === page ? selectionFromFragment(window.location.hash, text) : null;
        if (range) {
          showPassage({ sourceId: requested.id, page, quote: text.slice(range.start, range.end), range }, true);
        } else {
          focusTarget.current = { sourceId: requested.id, page };
          setPage(page);
        }
      }
      const pending = saveAfterLogin.current;
      saveAfterLogin.current = null;
      if (pending) {
        try {
          const slot = await saveSource(userId, pending);
          if (current) {
            setSources(previous => previous.map(s => s.id === pending.id ? { ...s, slot } : s));
            setSelection(pending.id); setPreviewID(pending.id); setNotice('Saved to your private library.');
          }
        } catch (error) { if (current) setNotice(error instanceof Error ? error.message : 'The file could not be saved.'); }
      }
    }).catch(() => { if (current) setNotice('Your saved library could not load. Reload to try again.'); });
    return () => { current = false; setBusy(false); setStatus(''); };
  }, [userId]); // Local documents remain available while a visitor signs in.

  function choose(id: string, first = sources.find(source => source.id === id)?.firstPage || 1) {
    setMarked(null); setSelection(id); setPreviewID(id); setPage(first); setTextMode(false); setTurnIndex(0);
    setAcross(false); setQuestion(''); setConfirmRemoval(false); setNotice('');
  }

  function showPassage(target?: Passage | null, focus = false) {
    if (!target) return;
    if (focus) focusTarget.current = target;
    setMarked(target); setPreviewID(target.sourceId); setPage(target.page); setTextMode(true); setConfirmRemoval(false);
  }

  const readingImport = useReadingImport();
  async function addFile(file?: File, choosePages = false) {
    if (!file || busy) return;
    const owner = ownerRef.current;
    setNotice(''); setBusy(true); setStatus('Reading your document…');
    try {
      if (sources.filter(s => s.id !== sampleID).length >= 6) throw new Error('Close a document before adding another.');
      const added = await readingImport.prepare(file, choosePages);
      if (!added) return;
      if (ownerRef.current === owner) { setSources(previous => [...previous, added]); choose(added.id, added.firstPage); }
    } catch (error) { setNotice(error instanceof Error ? error.message : 'The document could not be read.'); }
    finally { setBusy(false); setStatus(''); }
  }

  async function ask(query: string) {
    const submitted = query.trim();
    if (!scope.length || busy || !submitted) return;
    if (!scope.some(s => s.pages.some(text => text.trim()))) { setNotice('These pages have no searchable text. Open the original PDF to read them.'); return; }
    if (!user) { setQuestion(submitted); setAccount(true); return; }
    if (scope.some(s => s.id !== sampleID && !s.slot)) {
      setNotice('Save the document to your library before asking about it.'); return;
    }
    const owner = user.uid;
    setBusy(true); setPending(submitted); setStatus('Reading the sources…'); setNotice('');
    try {
      const reply = await cloudStudyAnswer(user, submitted, null, null, searchAcross ? null : selection,
        turn ? { question: turn.question, answer: turn.content } : undefined);
      if (ownerRef.current !== owner) return;
      setThreads(current => ({ ...current, [threadKey]: [{ ...reply, question: submitted }, ...(current[threadKey] || [])].slice(0, 12) }));
      setTurnIndex(0); setQuestion(''); showPassage(citationPassage(reply.citations[0]));
    } catch (error) { if (ownerRef.current === owner) setNotice(error instanceof Error ? error.message : 'Please try again.'); }
    finally { if (ownerRef.current === owner) { setBusy(false); setPending(''); setStatus(''); } }
  }

  async function save() {
    const source = shown;
    if (!source) return;
    if (!user) { saveAfterLogin.current = source; setAccount(true); return; }
    const owner = user.uid;
    setSyncing(true); setNotice('');
    try {
      const slot = await saveSource(owner, source);
      if (ownerRef.current === owner) {
        setSources(previous => previous.map(s => s.id === source.id ? { ...s, slot } : s));
        setNotice('Saved to your private library.');
      }
    } catch (error) { if (ownerRef.current === owner) setNotice(error instanceof Error ? error.message : 'The file could not be saved.'); }
    finally { setSyncing(false); }
  }

  async function remove() {
    const source = shown;
    if (!source) return;
    const owner = user?.uid;
    setSyncing(true); setNotice('');
    try {
      if (source.slot && owner) await removeSource(owner, source);
      if (ownerRef.current !== owner) return;
      setSources(previous => previous.filter(s => s.id !== source.id));
      setThreads(previous => {
        const retained = { ...previous };
        delete retained[source.id]; delete retained['open-documents'];
        return retained;
      });
      choose(sampleID);
    } catch { setNotice('Your document could not be removed. Try again.'); }
    finally { setSyncing(false); }
  }

  if (account && !user) return <div className="passage-signin">
    <button className="passage-back" onClick={() => { saveAfterLogin.current = null; setAccount(false); }}>← Back to reader</button>
    <LoginPage onLogin={async (email, password) => { await login(email, password); setAccount(false); }}
      onSignUp={async (name,email,password) => { await signUp(name,email,password); setAccount(false); }} onResetPassword={resetPassword} />
  </div>;
  return <main className="passage-app" data-theme={theme}>
    <header className="passage-bar">
      <a className="passage-brand" href="/"><LibraryBig size={24} strokeWidth={1.6}/>RAG Scholar</a>
      <nav aria-label="Reader account"><a className="reader-home-link" href="/">Workspace</a>
        <button className="reader-theme" onClick={() => setThemeMode(theme === 'dark' ? 'light' : 'dark')} aria-label="Change colour theme" title={theme === 'dark' ? 'Use light mode' : 'Use dark mode'}>{theme === 'dark' ? <Sun size={18}/> : <Moon size={18}/>}</button>
        {user ? <button className="reader-account" onClick={async () => { setAccount(false); await logout(); }}>Sign out</button> :
          <button className="reader-account" onClick={() => setAccount(true)}>Sign in <ArrowRight size={14}/></button>}
      </nav>
    </header>
    {readingImport.picker}
    <div className="passage-layout">
      <aside className="passage-shelf" aria-label="Documents">
        <div className="shelf-heading"><h2>Library</h2><span>{sources.length}</span></div>
        <button className="passage-import" onClick={() => pickRef.current?.click()} disabled={busy || syncing}><Plus size={16}/> Open a document</button>
        <input ref={pickRef} type="file" aria-label="Open a document" hidden accept=".pdf,.docx,.md,.txt" onChange={e => { void addFile(e.target.files?.[0]); e.target.value=''; }} />
        <label className="reader-select-range">Choose pages from a PDF
          <input type="file" className="sr-only" aria-label="Choose pages from a PDF" accept=".pdf" disabled={busy || syncing}
            onChange={e => { void addFile(e.target.files?.[0], true); e.target.value = ''; }} />
        </label>
        <ul>{sources.map(s => <li key={s.id}><button aria-current={s.id === selection ? 'true' : undefined} disabled={busy || syncing} onClick={() => choose(s.id)}>
          {s.id === sampleID ? <BookOpen size={16}/> : <FileText size={16}/>}<span>{s.name}<small>{s.id === sampleID ? 'Sample · NASA' : s.slot ? 'Saved to library' : 'On this device'}</small></span>
        </button></li>)}</ul>
        <p className="passage-device">{user ? 'Your saved documents are available on your other devices.' : 'Sign in to keep up to 12 documents across devices.'}</p>
      </aside>
      <div className="passage-workspace">
        <header className="reader-document-heading">
          {shown?.id === sampleID && <p className="reader-dateline"><span>NASA / JPL-Caltech</span><time dateTime="2021-04-19">19 April 2021</time></p>}
          <h1>{shown?.name || 'Open a document'}</h1>
          {shown && shown.id !== sampleID && <div className="passage-meta">
            <span>{shown.mime === 'application/pdf' ? (shown.firstPage && (shown.firstPage > 1 || shown.totalPages !== shown.pages.length) ? 'Pages ' + shown.firstPage + '–' + shown.pages.length + ' · ' + searchablePages(shown) : shown.pages.length + (shown.pages.length === 1 ? ' page · PDF' : ' pages · PDF')) : 'Text document'}</span>
            {!shown.slot && <button disabled={syncing || (!!user && !synced) || busy} onClick={save}>Save to library</button>}
            <button disabled={busy || syncing} onClick={() => shown.slot ? setConfirmRemoval(true) : void remove()}>{shown.slot ? 'Remove from library' : 'Close document'}</button>
          </div>}
          {confirmRemoval && <div className="passage-confirm">Remove this document from your saved library?
            <button onClick={remove} disabled={syncing}>Remove</button><button onClick={() => setConfirmRemoval(false)}>Cancel</button></div>}
        </header>
        {shown && <ReaderPage source={shown} page={page} setPage={setPage} textMode={textMode} setTextMode={setTextMode} answer={marked}/>}
        <aside className="passage-notes" aria-label="Questions and evidence">
          <form className="passage-question" onSubmit={(e: FormEvent) => { e.preventDefault(); void ask(question); }}>
            <label htmlFor="passage-question">{searchAcross ? 'Ask your documents' : 'Ask this document'}</label>
            {personal.length > 1 && source?.id !== sampleID && <div className="reader-scope" role="group" aria-label="Search scope">
              <button type="button" aria-pressed={!searchAcross} disabled={busy} onClick={() => { setAcross(false); setTurnIndex(0); choose(shown?.id || selection); }}>This document</button>
              <button type="button" aria-pressed={searchAcross} disabled={busy} onClick={() => { setAcross(true); setTurnIndex(0); }}>All {personal.length} documents</button>
            </div>}
            <div className="reader-composer">
              <textarea id="passage-question" rows={2} value={question} maxLength={1800} placeholder={turn ? 'Ask a follow-up…' : 'What would you like to find?'} onChange={e => setQuestion(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(question); } }} />
              <button disabled={!source || !question.trim() || busy} type="submit">Ask <ArrowRight size={15}/></button>
            </div>
          </form>
          {source?.id === sampleID && !turn && !pending && <button className="passage-example" disabled={busy} onClick={() => ask(questionHint)}><ArrowDownRight size={15}/>{questionHint}</button>}
          <div role="status" aria-live="polite" className="passage-status">{status || notice}</div>
          {pending && <p className="reader-current-question">{pending}</p>}
          {turn && !pending && <article className="passage-answer" aria-label="Answer" aria-live="polite">
            <p className="reader-current-question">{turn.question}</p>
            <CitationRenderer content={turn.content} citations={turn.citations} messageIndex={0}
              onCitation={citation => showPassage(citationPassage(citation), true)} />
          </article>}
          {turns.length > 1 && <details className="reader-history"><summary><ClipboardList size={16}/> Earlier questions <span>{turns.length - 1}</span></summary>
            <ul>{turns.map((entry, i) => i !== turnIndex && <li key={i}><button disabled={busy} onClick={() => { setTurnIndex(i); showPassage(citationPassage(entry.citations[0])); }}>{entry.question}<ChevronRight size={14}/></button></li>)}</ul>
          </details>}
          {!turn && !pending && <details className="reader-model-info"><summary>How this reader works</summary><p>You can open files before signing in. When you save a reading and allow AI search, OpenAI processes its text once to make it searchable. Each question uses matching passages, and you can open the pages cited in the answer.</p></details>}
        </aside>
      </div>
    </div>
    <footer><a href="/reader-privacy.html">Privacy and support</a>
      {user && !deletingAccount && <button onClick={() => { setDeletingAccount(true); setAccountNotice(''); }}>Delete account</button>}
      {user && deletingAccount && <form className="passage-account-delete" onSubmit={async e => {
        e.preventDefault(); if (syncing) return;
        setSyncing(true); setAccountNotice('');
        try { await eraseReaderAccount(user, password); setAccountNotice('Your account and saved reader documents have been deleted.'); }
        catch { setAccountNotice('Deletion could not finish. Check your password and connection, then try again.'); }
        finally { setPassword(''); setSyncing(false); }
      }}>
        <label htmlFor="delete-password">Enter your password to permanently delete your account and saved documents.</label>
        <input id="delete-password" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required />
        <button type="submit" disabled={syncing || !password}>Permanently delete account</button>
        <button type="button" disabled={syncing} onClick={() => { setDeletingAccount(false); setPassword(''); setAccountNotice(''); }}>Cancel</button>
      </form>}
      {accountNotice && <p role="status">{accountNotice}</p>}
    </footer>
  </main>;
}
