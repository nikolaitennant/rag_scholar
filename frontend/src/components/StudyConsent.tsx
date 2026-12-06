import React, { useEffect, useRef, useState } from 'react';

interface Permission { uid: string; finish: (accept: boolean) => void }
const eventName = 'rag-scholar-study-permission';
const preference = (uid: string) => 'rag-scholar:openai-study-v1:' + uid;

export function forgetStudyPermission(uid: string) {
  try { localStorage.removeItem(preference(uid)); } catch { /* Private browsing asks each time. */ }
}

export async function allowStudyAI(uid: string) {
  try { if (localStorage.getItem(preference(uid)) === 'yes') return; } catch { /* Private browsing. */ }
  const accepted = await new Promise<boolean>(finish => {
    window.dispatchEvent(new CustomEvent<Permission>(eventName, { detail: { uid, finish } }));
  });
  if (!accepted) throw new Error('Your question was not sent. You can keep reading your documents.');
  try { localStorage.setItem(preference(uid), 'yes'); } catch { /* Ask again next time. */ }
}

export function StudyConsent() {
  const [request, setRequest] = useState<Permission | null>(null);
  const current = useRef<Permission | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const onRequest = (event: Event) => {
      current.current?.finish(false);
      current.current = (event as CustomEvent<Permission>).detail;
      setRequest(current.current);
    };
    window.addEventListener(eventName, onRequest);
    return () => { window.removeEventListener(eventName, onRequest); current.current?.finish(false); };
  }, []);
  useEffect(() => { if (request && !dialog.current?.open) dialog.current?.showModal(); }, [request]);
  function finish(value: boolean) {
    current.current?.finish(value);
    current.current = null;
    setRequest(null);
    dialog.current?.close();
  }
  return <dialog ref={dialog} className="study-permission" aria-labelledby="study-permission-title"
    onCancel={e => { e.preventDefault(); finish(false); }}>
    <h2 id="study-permission-title">Use OpenAI for study chat?</h2>
    <p>When you ask a question, RAG Scholar sends OpenAI the question, recent messages in this chat and relevant excerpts from your selected readings. You can open each citation to check the answer.</p>
    <p><a href="/reader-privacy.html" target="_blank" rel="noreferrer">Privacy and data use</a></p>
    <div><button type="button" onClick={() => finish(false)}>Just read</button>
      <button type="button" onClick={() => finish(true)}>Use OpenAI</button></div>
  </dialog>;
}
