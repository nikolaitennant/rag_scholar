import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileText, MessageSquare, Search, X } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { hostedWorkspace } from '../services/api';
import { Document, UserClass } from '../types';
import './SettingsModal.css';

interface ChatSession {
  id: string;
  class_id?: string | null;
  name: string;
}

interface GlobalSearchOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  activeClass: UserClass | null;
  documents: Document[];
  chatSessions: ChatSession[];
  onSelectDocument: (documentId: string) => void;
  onSelectChat: (sessionId: string) => void;
}

export function GlobalSearchOverlay({ isOpen, onClose, activeClass, documents, chatSessions, onSelectDocument, onSelectChat }: GlobalSearchOverlayProps) {
  const { theme } = useTheme();
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<'class' | 'all'>('class');
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!isOpen || !element) return;
    element.showModal();
    return () => {
      element.close();
      setQuery('');
      setScope('class');
    };
  }, [isOpen]);

  if (!isOpen) return null;
  const text = query.trim().toLowerCase();
  const course = scope === 'class' ? activeClass?.id : undefined;
  const files = documents.filter(doc => (!course || doc.assigned_classes?.includes(course)) && doc.filename.toLowerCase().includes(text));
  const chats = chatSessions.filter(chat => (!course || chat.class_id === course) && chat.name?.toLowerCase().includes(text));
  const count = files.length + chats.length;

  return createPortal(
    <dialog ref={dialog} aria-label="Search workspace" className="study-settings study-search" data-theme={theme}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => {
        if (event.target !== dialog.current) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
      }}>
      <header className="study-search-header">
        <Search size={19} aria-hidden="true" />
        <input autoFocus type="text" aria-label="Search chats and documents" placeholder="Search chats and documents…"
          value={query} onChange={event => setQuery(event.target.value)} />
        <button type="button" aria-label="Close search" onClick={onClose}><X size={19} /></button>
      </header>
      {activeClass && <div className="study-search-scope" role="group" aria-label="Search scope">
        <button type="button" aria-pressed={scope === 'class'} onClick={() => setScope('class')}>{activeClass.name} only</button>
        <button type="button" aria-pressed={scope === 'all'} onClick={() => setScope('all')}>All workspaces</button>
      </div>}
      <div className="study-settings-body study-search-results">
        {!text ? <p>Find a reading or a saved conversation by name.</p> : count === 0 ? <p role="status">No matches for “{query.trim()}”.</p> : <>
          {!!files.length && <section><h2>Documents <small>{files.length}</small></h2><ul>
            {files.map(doc => {
              const label = <><FileText size={17} aria-hidden="true" /><span>{doc.filename}</span></>;
              return <li key={doc.id}>{hostedWorkspace ? (
                <a target="_blank" rel="noreferrer" href={'/reader?' + new URLSearchParams({ source: doc.id, page: '1' })} onClick={onClose}>{label}</a>
              ) : <button type="button" onClick={() => { onSelectDocument(doc.id); onClose(); }}>{label}</button>}</li>;
            })}
          </ul></section>}
          {!!chats.length && <section><h2>Chats <small>{chats.length}</small></h2><ul>
            {chats.map(chat => <li key={chat.id}><button type="button" onClick={() => { onSelectChat(chat.id); onClose(); }}>
              <MessageSquare size={17} aria-hidden="true" /><span>{chat.name}</span>
            </button></li>)}
          </ul></section>}
        </>}
      </div>
    </dialog>, document.body
  );
}
