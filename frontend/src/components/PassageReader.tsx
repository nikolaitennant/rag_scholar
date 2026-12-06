import React, { FormEvent, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, BookOpen, ChevronRight, FilePlus, X } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { useUser } from '../contexts/UserContext';
import { eraseReaderAccount, loadLibrary, ReaderSource, removeSource, saveSource } from '../services/passageLibrary';
import { LoginPage } from './LoginPage';
import { readPDF } from '../services/passagePDF';
import './PassageReader.css';

type Answer = { answer: string; offset: number; quote: string; sourceId: string; page: number };
const report = 'https://www.nasa.gov/news-release/nasas-ingenuity-mars-helicopter-succeeds-in-historic-first-flight/';
const photo = 'https://science.nasa.gov/photojournal/ingenuitys-first-black-and-white-image-from-the-air/';
const sampleID = 'ingenuity-flight-note';
const questionHint = 'How long did Ingenuity’s first flight last?';

export function PassageReader() {
  const { user, login, signUp, resetPassword, logout } = useUser();
  const { theme, setThemeMode } = useTheme();
  const [account, setAccount] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [password, setPassword] = useState('');
  const [accountNotice, setAccountNotice] = useState('');
  const [sources, setSources] = useState<ReaderSource[]>([]);
  const [selection, setSelection] = useState(sampleID);
  const [question, setQuestion] = useState('');
  const [asked, setAsked] = useState('');
  const [answer, setAnswer] = useState<Answer | null | undefined>();
  const [notice, setNotice] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [synced, setSynced] = useState(false);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const workerRef = useRef<Worker | null>(null);
  const previousOwner = useRef<string | undefined>(undefined);
  const saveAfterLogin = useRef<ReaderSource | null>(null);
  const ownerRef = useRef(user?.uid);
  ownerRef.current = user?.uid;
  const pickRef = useRef<HTMLInputElement>(null);
  const questionRef = useRef<HTMLInputElement>(null);
  const source = sources.find(s => s.id === selection);
  const evidence = sources.find(s => s.id === answer?.sourceId);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/examples/ingenuity-flight-note.md', { signal: controller.signal }).then(async response => {
      if (!response.ok || response.headers.get('content-type')?.includes('text/html')) throw new Error();
      const raw = await response.text();
      const pages = [raw.split('\n\n').slice(1,3).join('\n\n')];
      setSources(current => [{ id: sampleID, name: 'Ingenuity’s first flight', mime: 'text/markdown', pages }, ...current.filter(s => s.id !== sampleID)]);
    }).catch(() => { if (!controller.signal.aborted) setNotice('The sample could not load. You can still open your own document.'); });
    return () => { controller.abort(); workerRef.current?.terminate(); };
  }, []);

  useEffect(() => {
    let current = true;
    setSynced(false);
    const switchedAccount = !!previousOwner.current && previousOwner.current !== user?.uid;
    previousOwner.current = user?.uid;
    setSources(previous => previous.filter(s => switchedAccount ? s.id === sampleID : !s.slot));
    if (switchedAccount) {
      setSelection(sampleID); saveAfterLogin.current = null; setQuestion('');
      setPassword(''); setDeletingAccount(false);
    }
    setAsked(''); setAnswer(undefined); setExpanded(false); setNotice('');
    if (user) loadLibrary(user.uid).then(async saved => {
      if (!current) return;
      setSources(previous => [...previous.filter(s => !saved.some(item => item.id === s.id)), ...saved]); setSynced(true);
      const pending = saveAfterLogin.current;
      saveAfterLogin.current = null;
      if (pending) {
        try {
          const slot = await saveSource(user.uid, pending);
          if (current) {
            setSources(previous => previous.map(s => s.id === pending.id ? { ...s, slot } : s));
            setSelection(pending.id); setNotice('Saved to your private library.');
          }
        } catch (error) { if (current) setNotice(error instanceof Error ? error.message : 'The file could not be saved.'); }
      }
    }).catch(() => { if (current) setNotice('Your saved library could not load. Reload to try again.'); });
    return () => { current = false; workerRef.current?.terminate(); workerRef.current = null; setBusy(false); setStatus(''); };
  }, [user?.uid]); // Local documents remain available while a visitor signs in.

  function runWorker<T>(payload: object): Promise<T> {
    const worker = workerRef.current ?? new Worker('/passage-worker.js', { type: 'module' });
    workerRef.current = worker;
    return new Promise((resolve, reject) => {
      worker.onmessage = event => {
        if (event.data.kind === 'status') setStatus(event.data.message);
        else if (event.data.kind === 'error') reject(new Error(event.data.message));
        else if (event.data.kind === 'result') resolve(event.data.result);
      };
      worker.onerror = () => { worker.terminate(); workerRef.current = null; reject(new Error('The reader was interrupted. Please try again.')); };
      worker.postMessage(payload);
    });
  }

  function choose(id: string) {
    setSelection(id); setAnswer(undefined); setAsked(''); setQuestion(''); setExpanded(false); setConfirmRemoval(false); setNotice('');
  }

  async function addFile(file?: File) {
    if (!file || busy) return;
    setNotice(''); setBusy(true); setStatus('Reading your document…');
    try {
      if (file.size > 4 * 1024 * 1024) throw new Error('Choose a file smaller than 4 MB.');
      if (sources.filter(s => s.id !== sampleID).length >= 6) throw new Error('Close a document before adding another.');
      const suffix = file.name.split('.').pop()?.toLowerCase();
      if (!['pdf', 'txt', 'md'].includes(suffix || '')) throw new Error('Choose a PDF, plain text or Markdown document.');
      const mime = suffix === 'pdf' ? 'application/pdf' : suffix === 'md' ? 'text/markdown' : 'text/plain';
      const pages = suffix === 'pdf' ? await readPDF(file) : [(await file.text()).replace(/\f/g, '\n')];
      if (!pages.some(page => page.trim())) throw new Error('This file has no readable text. For a scan, use a PDF with a text layer.');
      if (pages.join('\f').length > 60000) throw new Error('Choose a document with 60,000 characters or fewer.');
      const added = { id: crypto.randomUUID(), name: file.name.slice(0,180), mime, pages, original: new Blob([file], { type: mime }) };
      setSources(previous => [...previous, added]); choose(added.id);
    } catch (error) { setNotice(error instanceof Error ? error.message : 'The document could not be read.'); }
    finally { setBusy(false); setStatus(''); }
  }

  async function ask(query: string) {
    if (!source || busy || !query.trim()) return;
    setBusy(true); setStatus('Finding relevant passages…'); setNotice(''); setExpanded(false); setAnswer(undefined);
    setAsked(query.trim()); setQuestion(query.trim());
    try {
      const result = await runWorker<Answer | null>({ kind: 'answer', question: query.trim(), sources: [{ id: source.id, pages: source.pages }] });
      setAnswer(result);
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Please try again.'); }
    finally { setBusy(false); setStatus(''); }
  }

  async function save() {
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
    if (!source) return;
    const owner = user?.uid;
    setSyncing(true); setNotice('');
    try {
      if (source.slot && owner) await removeSource(owner, source);
      if (ownerRef.current !== owner) return;
      setSources(previous => previous.filter(s => s.id !== source.id)); choose(sampleID);
    } catch { setNotice('Your document could not be removed. Try again.'); }
    finally { setSyncing(false); }
  }

  const [originalURL, setOriginalURL] = useState('');
  useEffect(() => {
    if (!evidence?.original) { setOriginalURL(''); return; }
    const url = URL.createObjectURL(evidence.original); setOriginalURL(url);
    return () => URL.revokeObjectURL(url);
  }, [evidence?.original]);

  if (account && !user) return <div className="passage-signin">
    <button className="passage-back" onClick={() => { saveAfterLogin.current = null; setAccount(false); }}>← Back to reader</button>
    <LoginPage onLogin={async (email, password) => { await login(email, password); setAccount(false); }}
      onSignUp={async (name,email,password) => { await signUp(name,email,password); setAccount(false); }} onResetPassword={resetPassword} />
  </div>;
  return <main className="passage-app" data-theme={theme}>
    <header className="passage-bar">
      <a className="passage-brand" href="/reader">RAG Scholar</a>
      <nav aria-label="Reader account">
        <button onClick={() => setThemeMode(theme === 'dark' ? 'light' : 'dark')} aria-label="Change colour theme">{theme === 'dark' ? 'Light' : 'Dark'}</button>
        {user ? <button onClick={async () => { setAccount(false); await logout(); }}>Sign out</button> :
          <button onClick={() => setAccount(true)}>Sign in</button>}
      </nav>
    </header>
    <div className="passage-layout">
      <aside className="passage-shelf" aria-label="Documents">
        <h2>Documents</h2>
        <button className="passage-import" onClick={() => pickRef.current?.click()} disabled={busy}><FilePlus size={16} /> Open a document</button>
        <input ref={pickRef} type="file" aria-label="Open a document" hidden accept=".pdf,.md,.txt" onChange={e => { void addFile(e.target.files?.[0]); e.target.value=''; }} />
        <ul>{sources.map(s => <li key={s.id}><button aria-current={s.id === selection ? 'true' : undefined} disabled={busy || syncing} onClick={() => choose(s.id)}>
          <BookOpen size={15} /><span>{s.name}<small>{s.id === sampleID ? 'NASA · sample' : s.slot ? 'Saved to library' : 'On this device'}</small></span>
        </button></li>)}</ul>
        <p className="passage-device">Questions run on your device. Sign in to save up to three documents across devices.</p>
      </aside>
      <section className="passage-desk">
        {source?.id === sampleID && <figure className="passage-photo">
          <img src="/examples/ingenuity-shadow.jpg" alt="Ingenuity’s shadow on Mars, photographed from the helicopter in flight." />
          <figcaption><a href={photo} target="_blank" rel="noreferrer">NASA/JPL-Caltech ↗</a></figcaption>
        </figure>}
        <h1>{source?.name || 'Open a document'}</h1>
        {source && <div className="passage-meta">
          <span>{source.id === sampleID ? '19 April 2021 · Reading note' : source.mime === 'application/pdf' ? source.pages.length + (source.pages.length === 1 ? ' page · PDF' : ' pages · PDF') : 'Text document'}</span>
          {source.id !== sampleID && <>{!source.slot && <button disabled={syncing || (!!user && !synced) || busy} onClick={save}>Save to library</button>}
            <button disabled={busy || syncing} onClick={() => source.slot ? setConfirmRemoval(true) : void remove()}>{source.slot ? 'Remove from library' : 'Close document'}</button></>}
        </div>}
        {confirmRemoval && <div className="passage-confirm">Remove this document from your saved library?
          <button onClick={remove} disabled={syncing}>Remove</button><button onClick={() => setConfirmRemoval(false)}>Cancel</button></div>}
        <form className="passage-question" onSubmit={(e: FormEvent) => { e.preventDefault(); void ask(question); }}>
          <label htmlFor="passage-question">Ask this document</label>
          <div><input ref={questionRef} id="passage-question" value={question} maxLength={320} placeholder="What would you like to find?" onChange={e => setQuestion(e.target.value)} />
            <button disabled={!source || !question.trim() || busy} type="submit">Ask <ChevronRight size={16} /></button></div>
        </form>
        {source?.id === sampleID && !asked && <button className="passage-example" disabled={busy} onClick={() => ask(questionHint)}>{questionHint} <ChevronRight size={14} /></button>}
        <div role="status" aria-live="polite" className="passage-status">{status || notice}</div>
        {answer === undefined && !asked && <p className="passage-model-note">The first question downloads the reading model, about 49 MB. Your document stays in this browser until you choose to save it.</p>}
        {answer !== undefined && <article className="passage-answer" aria-label="Answer">
          <h2>{answer ? 'In the source' : 'No supported answer'}</h2>
          {answer && evidence ? <>
            <p className="passage-result">{answer.answer}</p>
            <button className="passage-source-link" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}><BookOpen size={16} /> {evidence.name}{evidence.mime === 'application/pdf' ? ' · p. ' + answer.page : ' · passage'} <ChevronRight size={15} /></button>
            {expanded && <section className="passage-evidence" aria-label="Source passage">
              <button className="passage-x" aria-label="Close passage" onClick={() => setExpanded(false)}><X size={16}/></button>
              <blockquote>{answer.quote.slice(0,answer.offset)}<mark>{answer.answer}</mark>{answer.quote.slice(answer.offset+answer.answer.length)}</blockquote>
              {(originalURL || evidence.id === sampleID) && <a href={evidence.id === sampleID ? report : originalURL+(evidence.mime === 'application/pdf' ? '#page='+answer.page : '')}
                target="_blank" rel="noreferrer">{evidence.id === sampleID ? 'Open NASA’s report' : 'Open original file'} <ArrowUpRight size={15}/></a>}
            </section>}
          </> : <p>I couldn’t find a passage that answers that question. Try a name, date or phrase from the document.</p>}
        </article>}
      </section>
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
