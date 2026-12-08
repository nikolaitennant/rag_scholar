import React, { FormEvent, ReactNode, useState } from 'react';
import {
  ArrowRight,
  ArrowUp,
  BookOpen,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  FileText,
  Folder,
  FolderOpen,
  Heart,
  Home,
  Library,
  MessageCircle,
  Plus,
  Search,
  Settings,
  SquarePen,
  Star,
} from 'lucide-react';
import type { Document, UserClass } from '../types';
import { hostedWorkspace } from '../services/api';
import './StudyDesktop.css';

export type WorkspacePage = 'home' | 'docs' | 'classes' | 'chat' | 'rewards' | 'settings';
interface Thread {
  id: string;
  name?: string;
  preview?: string;
  updated_at?: string;
}
interface Props {
  page: WorkspacePage;
  navigate: (page: WorkspacePage) => void;
  name: string;
  greeting: string;
  theme: string;
  classes: UserClass[];
  active: UserClass | null;
  documents: Document[];
  threads: Thread[];
  points: number;
  onChoose: (course: UserClass) => void;
  onCreate: (kind: 'class' | 'project') => void;
  onSelectThread: (id: string) => void;
  onAsk: (question: string) => void;
  onNewChat: () => void;
  onSearch: () => void;
  onScope: () => void;
  onSettings: () => void;
  onTools: () => void;
  upload: ReactNode;
  chat: ReactNode;
  detail: ReactNode;
}
const nav = [
  { id: 'home' as const, label: 'Home', icon: Home },
  { id: 'docs' as const, label: 'Documents', icon: FileText },
  { id: 'classes' as const, label: 'Classes & projects', icon: FolderOpen },
  { id: 'chat' as const, label: 'Chat', icon: MessageCircle },
];
export function StudyDesktop(p: Props) {
  const [draft, setDraft] = useState('');
  const files = p.documents.filter((d) => !p.active || d.assigned_classes?.includes(p.active.id));
  const day = new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date());
  const initials = p.name.trim().slice(0, 1).toUpperCase();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (draft.trim()) {
      p.onAsk(draft.trim());
      setDraft('');
    }
  };
  return (
    <div className="desktop-studio" data-theme={p.theme}>
      <aside className="studio-rail">
        <div className="studio-brand">
          <img src="/study/icon.png" alt="" />
          RAG Scholar
        </div>
        <nav aria-label="Primary navigation">
          {nav.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              aria-current={p.page === id ? 'page' : undefined}
              onClick={() => p.navigate(id)}
            >
              <Icon size={18} />
              {label}
            </button>
          ))}
        </nav>
        <div className="studio-rail-label">
          <span>Workspaces</span>
          <button aria-label="Create a workspace" onClick={() => p.onCreate('class')}>
            <Plus size={17} />
          </button>
        </div>
        <div className="studio-places">
          {p.classes.map((course) => (
            <button
              key={course.id}
              title={course.name}
              aria-pressed={course.id === p.active?.id}
              onClick={() => p.onChoose(course)}
            >
              {course.kind === 'project' ? <Folder size={16} /> : <BookOpen size={16} />}
              <span>{course.name}</span>
            </button>
          ))}
          {!p.classes.length && (
            <button onClick={() => p.onCreate('class')}>
              <Plus size={16} />
              Add your first class
            </button>
          )}
        </div>
        <div className="studio-account">
          <button onClick={p.onTools}>
            <CircleHelp size={17} />
            Library tools & help
          </button>
          <button aria-label="Account settings" onClick={p.onSettings}>
            <span className="studio-initial">{initials}</span>
            <span>{p.name}</span>
            <Settings size={16} />
          </button>
        </div>
      </aside>
      <div className="studio-panel">
        <header className="studio-toolbar">
          <button onClick={p.onScope}>
            <Library size={17} />
            {p.active?.name || 'All workspaces'}
            <ChevronDown size={14} />
          </button>
          <button className="studio-search" onClick={p.onSearch}>
            <Search size={16} />
            <span>Search workspace</span>
          </button>
        </header>
        {p.page === 'home' ? (
          <main className="studio-scroll">
            <div className="studio-content">
              <header className="studio-greeting">
                <p>{day}</p>
                <h1>
                  {p.greeting} <Heart className="studio-greeting-heart" aria-hidden="true" />
                </h1>
              </header>
              <div className="studio-columns">
                <div className="studio-primary">
                  <form className="studio-question" onSubmit={submit}>
                    <label htmlFor="studio-question-input">
                      {p.active ? 'Ask ' + p.active.name : 'Ask your library'}
                    </label>
                    <div>
                      <input
                        id="studio-question-input"
                        aria-label="Your question"
                        maxLength={1800}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        placeholder="What would you like to understand?"
                      />
                      <button aria-label="Send question" type="submit" disabled={!draft.trim()}>
                        <ArrowUp size={19} />
                      </button>
                    </div>
                    <p className="studio-question-sources">
                      <BookOpen size={15} aria-hidden="true" />
                      <span>{files.length ? (files.length === 1 ? '1 reading' : files.length + ' readings')
                        + (p.active ? ' in this workspace' : ' in your library') : 'No readings added yet'}</span>
                      <button type="button" onClick={() => p.navigate('docs')}>{files.length ? 'View readings' : 'Add a reading'} <ArrowRight size={13} /></button>
                    </p>
                  </form>
                  <section className="studio-section">
                    <div className="studio-section-title">
                      <h2>Recent chats</h2>
                      <button aria-label="New chat" onClick={p.onNewChat}>
                        <SquarePen size={17} />
                      </button>
                    </div>
                    {p.threads.length ? (
                      <ul className="studio-rows">
                        {p.threads.slice(0, 5).map((chat) => (
                          <li key={chat.id}>
                            <button onClick={() => p.onSelectThread(chat.id)}>
                              <MessageCircle size={17} />
                              <span>{chat.name || chat.preview}</span>
                              <ChevronRight size={15} />
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="studio-empty">
                        Your conversations will appear here after your first question.
                      </p>
                    )}
                  </section>
                  <section className="studio-section">
                    <div className="studio-section-title">
                      <h2>Classes & projects</h2>
                      <button onClick={() => p.navigate('classes')}>
                        View all <ArrowRight size={14} />
                      </button>
                    </div>
                    <ul className="studio-rows">
                      {p.classes.slice(0, 4).map((course) => (
                        <li key={course.id}>
                          <button onClick={() => p.onChoose(course)}>
                            <span className="studio-file-icon">
                              {course.kind === 'project' ? <Folder size={18} /> : <BookOpen size={18} />}
                            </span>
                            <span>
                              <strong>{course.name}</strong>
                              <small>{course.kind === 'project' ? 'Project' : 'Class'}</small>
                            </span>
                            <ChevronRight size={15} />
                          </button>
                        </li>
                      ))}
                    </ul>
                    <div className="studio-create">
                      <button onClick={() => p.onCreate('class')}>
                        <Plus size={15} />
                        New class
                      </button>
                      <button onClick={() => p.onCreate('project')}>
                        <Plus size={15} />
                        New project
                      </button>
                    </div>
                  </section>
                </div>
                <aside className="studio-inspector">
                  <section className="studio-sources">
                    {p.upload}
                    {files.length > 0 && (
                      <ul>
                        {files.slice(0, 3).map((doc) => (
                          <li key={doc.id}>
                            {hostedWorkspace ? (
                              <a href={'/reader?' + new URLSearchParams({ source: doc.id, page: '1' })} target="_blank" rel="noreferrer">
                                <FileText size={15} /><span>{doc.filename}</span><ChevronRight size={14} />
                              </a>
                            ) : <span><FileText size={15} />{doc.filename}</span>}
                          </li>
                        ))}
                      </ul>
                    )}
                    {files.length > 3 && <button className="studio-more-sources" onClick={() => p.navigate('docs')}>View all documents <ArrowRight size={14} /></button>}
                  </section>
                  <button className="studio-progress-card" onClick={() => p.navigate('rewards')}>
                    <Star size={17} aria-hidden="true" />
                    <span>Learning progress</span>
                    <small>{p.points.toLocaleString()} pts</small>
                    <ChevronRight size={15} aria-hidden="true" />
                  </button>
                </aside>
              </div>
            </div>
          </main>
        ) : p.page === 'chat' ? (
          <div className="studio-chat">{p.chat}</div>
        ) : (
          <div className="studio-details">{p.detail}</div>
        )}
      </div>
    </div>
  );
}
