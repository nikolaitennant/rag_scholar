import React, { FormEvent, ReactNode, useEffect, useRef, useState } from 'react';
import { ArrowUp } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { Message } from '../types';
import { CommandSuggestions } from './CommandSuggestions';
import { getCommandSuggestions } from '../utils/commandParser';
import { CitationRenderer } from './citations/CitationRenderer';

interface ChatInterfaceProps {
  libraryUpload: ReactNode;
  messages: Message[];
  onSendMessage: (message: string) => Promise<void>;
  isLoading: boolean;
}

export function ChatInterface({ libraryUpload, messages, onSendMessage, isLoading }: ChatInterfaceProps) {
  const [input, setInput] = useState('');
  const [suggesting, setSuggesting] = useState(false);
  const transcript = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const panel = transcript.current;
    if (panel && messages.length) panel.scrollTop = panel.scrollHeight;
  }, [messages]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const question = input.trim();
    if (!question || isLoading) return;
    setInput('');
    setSuggesting(false);
    void onSendMessage(question);
  };

  return (
    <main className="studio-conversation" aria-label="Chat">
      <div className="studio-transcript" ref={transcript}>
        {messages.length === 0 && !isLoading ? (
          <section className="studio-new-chat">
            <h1>New conversation</h1>
            {libraryUpload}
          </section>
        ) : (
          <div className="studio-thread" role="log" aria-label="Conversation">
            {messages.map((message, index) => (
              <div key={index} className="studio-turn" data-speaker={message.role}>
                {message.role === 'assistant' ? (
                  <CitationRenderer content={message.content} citations={message.citations || []} messageIndex={index} />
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
    </main>
  );
}
