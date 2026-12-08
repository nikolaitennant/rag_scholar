import { StudyChatScenery } from './StudyChatScenery';
import React, { FormEvent, ReactNode, useEffect, useRef, useState } from 'react';
import { ArrowUp } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { Citation, Message } from '../types';
import { CommandSuggestions } from './CommandSuggestions';
import { getCommandSuggestions } from '../utils/commandParser';
import { CitationRenderer, SourceDetails } from './citations/CitationRenderer';

interface ChatInterfaceProps {
  earlier?: React.ReactNode;
  libraryUpload: ReactNode;
  messages: Message[];
  onSendMessage: (message: string, focus?: Citation) => Promise<void>;
  isLoading: boolean;
}

export function ChatInterface({ libraryUpload, earlier, messages, onSendMessage, isLoading }: ChatInterfaceProps) {
  const [focused, setFocused] = useState<Citation | null>(null);
  const [wide, setWide] = useState(() => matchMedia('(min-width: 900px)').matches);
  const trigger = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const media = matchMedia('(min-width: 900px)');
    const resize = () => { setWide(media.matches); if (!media.matches) setFocused(null); };
    media.addEventListener('change', resize); return () => media.removeEventListener('change', resize);
  }, []);
  const [input, setInput] = useState('');
  const [suggesting, setSuggesting] = useState(false);
  const transcript = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const panel = transcript.current;
    if (panel && messages.length) panel.scrollTop = panel.scrollHeight;
  }, [messages.at(-1)]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const question = input.trim();
    if (!question || isLoading) return;
    setInput('');
    setSuggesting(false);
    void onSendMessage(question, focused || undefined);
  };

  return (
    <main className={'studio-conversation' + (focused && wide ? ' reading-along' : '')} aria-label="Chat">
      <StudyChatScenery quiet={messages.length > 0} />
      <div className="studio-transcript" ref={transcript}>
        {messages.length === 0 && !isLoading ? (
          <section className="studio-new-chat">
            <h1>New conversation</h1>
            {libraryUpload}
          </section>
        ) : (
          <div className="studio-thread" role="log" aria-label="Conversation">
            {earlier}
            {messages.map((message, index) => (
              <div key={index} className="studio-turn" data-speaker={message.role}>
                {message.role === 'assistant' ? (
                  <CitationRenderer content={message.content} citations={message.citations || []} messageIndex={index}
                    inspect={wide ? citation => { trigger.current = document.activeElement as HTMLElement; setFocused(citation); } : undefined} />
                ) : <ReactMarkdown>{message.content}</ReactMarkdown>}
              </div>
            ))}
            {isLoading && <p className="studio-chat-status" role="status">Searching your readings…</p>}
          </div>
        )}
      </div>
      <div className="studio-composer">
        <form onSubmit={submit}>
          <CommandSuggestions suggestions={getCommandSuggestions(input)} visible={suggesting}
            onSelect={command => { setInput(command); setSuggesting(false); field.current?.focus(); }} />
          <input ref={field} type="text" maxLength={1800} aria-label="Your question" placeholder="Ask a study question…"
            value={input} onChange={event => { setInput(event.target.value); setSuggesting(event.target.value.startsWith('/')); }}
            onKeyDown={event => { if (event.key === 'Escape') setSuggesting(false); }} />
          <button type="submit" aria-label="Send question" disabled={!input.trim() || isLoading}>
            <ArrowUp size={21} aria-hidden="true" />
          </button>
        </form>
      </div>
      {wide && focused && <aside className="study-source-dialog study-source-pane" aria-label={'Source passage from ' + focused.source}>
        <SourceDetails key={JSON.stringify([focused.document_id, focused.page, focused.preview])}
          citation={focused} expanded close={() => { setFocused(null); trigger.current?.focus(); }} />
      </aside>}
    </main>
  );
}
