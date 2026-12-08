import { StudyChatScenery } from './StudyChatScenery';
import React, { useEffect, useRef } from 'react';
import { Plus, ArrowUp } from 'lucide-react';
import { Message, UserClass } from '../types';
import { useTheme } from '../contexts/ThemeContext';
import { CommandSuggestions } from './CommandSuggestions';
import { getCommandSuggestions } from '../utils/commandParser';
import { DOMAIN_TYPE_INFO } from '../constants/domains';
import { MobileCitationRenderer } from './citations/MobileCitationRenderer';
import ReactMarkdown from 'react-markdown';


interface MobileChatInterfaceProps {
  earlier?: React.ReactNode;
  libraryUpload: React.ReactNode;
  messages: Message[];
  mobileInput: string;
  setMobileInput: (value: string) => void;
  showCommandSuggestions: boolean;
  setShowCommandSuggestions: (show: boolean) => void;
  isChatLoading: boolean;
  activeClass: UserClass | null;
  handleNewChat: () => void;
  handleSendMessage: (message: string) => void;
}

export const MobileChatInterface: React.FC<MobileChatInterfaceProps> = ({
  libraryUpload, earlier,
  messages,
  mobileInput,
  setMobileInput,
  showCommandSuggestions,
  setShowCommandSuggestions,
  isChatLoading,
  activeClass,
  handleNewChat,
  handleSendMessage,
}) => {
  const { theme } = useTheme();

  const transcript = useRef<HTMLDivElement>(null);
  const lastMessage = useRef<HTMLDivElement>(null);
  const following = useRef(true);

  useEffect(() => {
    const pane = transcript.current;
    const item = lastMessage.current;
    if (pane && item && following.current) {
      // Bring the start of a new answer into view, including when it is several screens long.
      pane.scrollTop += item.getBoundingClientRect().top - pane.getBoundingClientRect().top - 12;
    }
  }, [messages.at(-1)]);

  return (
    <div className="study-phone-chat">
      <StudyChatScenery quiet={messages.length > 0} />
      <div className="study-chat-header flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="ios-title truncate">
            {activeClass ? activeClass.name : 'RAG Scholar'}
          </h1>
          {activeClass && (
            <p className="ios-caption opacity-70 mt-1">
              {DOMAIN_TYPE_INFO[activeClass.domainType]?.label ||
                activeClass.domainType}
            </p>
          )}
        </div>
        <button
          aria-label="New chat" onClick={handleNewChat}
          className="study-new-chat"
          style={{ WebkitTapHighlightColor: 'transparent' }}
        >
          <Plus size={19} />
        </button>
      </div>

      {/* Chat Content */}
      <div className="study-transcript" ref={transcript} onScroll={event => {
        const pane = event.currentTarget;
        following.current = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 80;
      }}>
          {messages.length === 0 ? (
            <div className="study-empty-chat">{libraryUpload}</div>
          ) : (
            <div className="space-y-4">
              {earlier}
              {messages.map((message, index) => (
                <div
                  key={index} ref={index === messages.length - 1 ? lastMessage : undefined}
                  className={`flex ${
                    message.role === 'user'
                      ? 'justify-end pr-1'
                      : 'justify-start pl-1 pr-3'
                  }`}
                >
                  <div
                    className={`${
                      message.role === 'user' ? 'max-w-[85%]' : 'w-full'
                    } ${
                      message.role === 'user'
                        ? `px-4 py-2 rounded-full overflow-hidden backdrop-blur-2xl ${
                            theme === 'dark'
                              ? 'bg-white/15 text-white'
                              : 'bg-white/10 text-black'
                          }`
                        : `px-0 py-0 bg-transparent border-0 shadow-none ${
                            theme === 'dark' ? 'text-white' : 'text-black'
                          }`
                    }`}
                    style={
                      message.role === 'user'
                        ? {
                            backdropFilter:
                              'blur(20px) saturate(120%) brightness(0.9)',
                            WebkitBackdropFilter:
                              'blur(20px) saturate(120%) brightness(0.9)',
                          }
                        : {}
                    }
                  >
                    <div
                      className={`prose prose-base max-w-none text-base ${
                        message.role === 'user' || theme === 'dark'
                          ? 'prose-invert'
                          : ''
                      }`}
                    >
                      {message.role === 'assistant' ? (
                        <MobileCitationRenderer
                          content={message.content}
                          citations={message.citations || []}
                          messageIndex={index}
                        />
                      ) : (
                        <ReactMarkdown
                          components={{
                            code: ({ className, children, ...props }) => {
                              const match =
                                /language-(\w+)/.exec(className || '');
                              const isInline = !className;
                              return !isInline && match ? (
                                <pre
                                  className={`rounded-lg p-3 overflow-x-auto border ${
                                    theme === 'dark'
                                      ? 'bg-black/20 border-white/10'
                                      : 'bg-white/20 border-black/10'
                                  }`}
                                >
                                  <code className={className} {...props}>
                                    {children}
                                  </code>
                                </pre>
                              ) : (
                                <code
                                  className={`px-1.5 py-0.5 rounded text-base border ${
                                    theme === 'dark'
                                      ? 'bg-black/20 border-white/10'
                                      : 'bg-white/20 border-black/10'
                                  }`}
                                  {...props}
                                >
                                  {children}
                                </code>
                              );
                            },
                            p: ({ children }) => (
                              <p className="mb-2 last:mb-0">{children}</p>
                            ),
                            ul: ({ children }) => (
                              <ul className="list-disc pl-4 mb-2">{children}</ul>
                            ),
                            ol: ({ children }) => (
                              <ol className="list-decimal pl-4 mb-2">
                                {children}
                              </ol>
                            ),
                            blockquote: ({ children }) => (
                              <blockquote
                                className={`border-l-2 pl-3 italic opacity-80 ${
                                  theme === 'dark'
                                    ? 'border-white/30'
                                    : 'border-black/30'
                                }`}
                              >
                                {children}
                              </blockquote>
                            ),
                          }}
                        >
                          {message.content}
                        </ReactMarkdown>
                      )}
                    </div>
                  </div>
                </div>
              ))}
              {isChatLoading && (
                <div className="flex justify-start">
                  <div className="flex space-x-1 p-3">
                    <div
                      className={`w-2 h-2 rounded-full animate-bounce ${
                        theme === 'dark' ? 'bg-white/60' : 'bg-black/60'
                      }`}
                    ></div>
                    <div
                      className={`w-2 h-2 rounded-full animate-bounce delay-75 ${
                        theme === 'dark' ? 'bg-white/60' : 'bg-black/60'
                      }`}
                    ></div>
                    <div
                      className={`w-2 h-2 rounded-full animate-bounce delay-150 ${
                        theme === 'dark' ? 'bg-white/60' : 'bg-black/60'
                      }`}
                    ></div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="study-composer">
          <div className="relative">
            <CommandSuggestions
              suggestions={getCommandSuggestions(mobileInput)}
              onSelect={(command) => {
                setMobileInput(command);
                setShowCommandSuggestions(false);
              }}
              visible={showCommandSuggestions}
            />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (mobileInput.trim() && !isChatLoading) {
                  following.current = true;
                  handleSendMessage(mobileInput.trim());
                  setMobileInput('');
                  setShowCommandSuggestions(false);
                }
              }}
            >
              <input
                type="text" enterKeyHint="send"
                value={mobileInput}
                onChange={(e) => {
                  const value = e.target.value;
                  setMobileInput(value);
                  setShowCommandSuggestions(value.startsWith('/'));
                }}
                placeholder="Ask a study question…" aria-label="Your question"
                className="ios-input w-full text-base focus:outline-none transition-all duration-300 ease-in-out"
                style={{
                  fontFamily:
                    '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif',
                  fontSize: '16px',
                  WebkitTapHighlightColor: 'transparent',
                  border: 'none',
                  boxShadow: 'none',
                }}
                disabled={isChatLoading}
              />
              <button type="submit" aria-label="Send question" disabled={isChatLoading || !mobileInput.trim()}>
                <ArrowUp size={20} aria-hidden="true" />
              </button>
            </form>
          </div>
        </div>
    </div>
  );
};