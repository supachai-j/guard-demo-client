import React, { useState, useRef, useEffect } from 'react';
import { Send, Bot, User, Loader2, MessageCircle, Minimize2, Maximize2, Minus, ImagePlus, X } from 'lucide-react';
import { ChatMessage, LakeraResult, AppConfig, DemoPromptSuggestion } from '../types';
import { apiService } from '../services/api';
import { useUI } from '../i18n/UIContext';
import { guardrailShortLabel } from '../i18n/guardrailLabel';
import { flowBus, signalFromLakera } from './flow/flowBus';

interface ChatWidgetProps {
  onLakeraToggle?: (enabled: boolean) => void;
  forceExpanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  config?: AppConfig | null;
}

const ChatWidget: React.FC<ChatWidgetProps> = ({ onLakeraToggle, forceExpanded, onExpandedChange, config }) => {
  const { t } = useUI();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputMessage, setInputMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [lastLakeraResult, setLastLakeraResult] = useState<LakeraResult | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  // Enlarge the expanded chat window into a big box (persists across sessions).
  const [isMaximized, setIsMaximized] = useState<boolean>(() => localStorage.getItem('chat_maximized') === '1');
  const [suggestions, setSuggestions] = useState<DemoPromptSuggestion[]>([]);
  const [currentSuggestion, setCurrentSuggestion] = useState<DemoPromptSuggestion | null>(null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [promptIdForNextSend, setPromptIdForNextSend] = useState<number | null>(null);
  const [conversationId, setConversationId] = useState<number | undefined>(undefined);
  const [streamMode, setStreamMode] = useState<boolean>(() => localStorage.getItem('chat_stream_mode') === '1');
  const [pendingImages, setPendingImages] = useState<string[]>([]);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Read selected image files → base64 data URLs for vision-capable models.
  // 4MB/file cap keeps the request body sane; most providers reject larger inline images anyway.
  const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = ''; // allow re-selecting the same file
    for (const file of files) {
      if (!file.type.startsWith('image/')) continue;
      if (file.size > MAX_IMAGE_BYTES) {
        console.warn(`Skipping ${file.name}: exceeds 4MB`);
        continue;
      }
      const dataUrl: string = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      setPendingImages(prev => [...prev, dataUrl]);
    }
  };

  const removePendingImage = (idx: number) => {
    setPendingImages(prev => prev.filter((_, i) => i !== idx));
  };

  // Handle external control of expanded state
  useEffect(() => {
    if (forceExpanded !== undefined) {
      setIsExpanded(forceExpanded);
    }
  }, [forceExpanded]);

  // Notify parent of expanded state changes
  useEffect(() => {
    onExpandedChange?.(isExpanded);
  }, [isExpanded, onExpandedChange]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // Sync textarea height whenever inputMessage changes (typing or e.g. selecting a saved prompt)
  const LINE_HEIGHT_PX = 20;
  const MAX_LINES = 4;
  const MAX_HEIGHT_PX = LINE_HEIGHT_PX * MAX_LINES;

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const newHeight = Math.min(el.scrollHeight, MAX_HEIGHT_PX);
    el.style.height = `${newHeight}px`;
    if (el.scrollHeight > MAX_HEIGHT_PX) {
      el.scrollTop = el.scrollHeight;
    }
  }, [inputMessage]);

  // Initialize Lakera result on mount
  useEffect(() => {
    const initializeLakeraResult = async () => {
      try {
        const result = await apiService.getLastLakeraResult();
        setLastLakeraResult(result);
      } catch {
        // No existing Lakera result, that's fine
      }
    };
    initializeLakeraResult();
  }, []);

  const hasLakeraViolations = () => {
    if (!lastLakeraResult) return false;
    return lastLakeraResult.flagged || lastLakeraResult.breakdown?.some(detector => detector.detected);
  };

  // Search for demo prompt suggestions
  const searchSuggestions = async (query: string) => {
    if (query.length < 2) {
      setSuggestions([]);
      setCurrentSuggestion(null);
      setShowSuggestions(false);
      return;
    }

    try {
      const response = await apiService.searchDemoPrompts(query);
      setSuggestions(response.suggestions);
      setCurrentSuggestion(response.suggestions[0] || null);
      setShowSuggestions(response.suggestions.length > 0);
    } catch (error) {
      console.error('Failed to search suggestions:', error);
      setSuggestions([]);
      setCurrentSuggestion(null);
      setShowSuggestions(false);
    }
  };

  // Complete the current suggestion
  const completeSuggestion = () => {
    if (currentSuggestion) {
      setInputMessage(currentSuggestion.full_content);
      setPromptIdForNextSend(currentSuggestion.prompt_id ?? null);
      setSuggestions([]);
      setCurrentSuggestion(null);
      setShowSuggestions(false);
      inputRef.current?.focus();
    }
  };

  // Handle input change with autocomplete (textarea resize is handled by useEffect on inputMessage)
  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInputMessage(e.target.value);
    searchSuggestions(e.target.value);
  };

  const handleSendMessage = async () => {
    if ((!inputMessage.trim() && pendingImages.length === 0) || isLoading) return;

    const sentImages = pendingImages;
    const userMessage: ChatMessage = {
      id: Date.now().toString(),
      role: 'user',
      content: inputMessage,
      timestamp: new Date(),
      ...(sentImages.length ? { images: sentImages } : {}),
    };

    setMessages(prev => [...prev, userMessage]);
    setInputMessage('');
    setPendingImages([]);
    setIsLoading(true);
    flowBus.emit({}); // in-flight pulse for the Demo data-plane diagram

    try {
      if (streamMode) {
        // Stream tokens via SSE, render incrementally.
        const assistantId = (Date.now() + 1).toString();
        setMessages(prev => [...prev, {
          id: assistantId, role: 'assistant', content: '', timestamp: new Date(),
        }]);
        let acc = '';
        for await (const ev of apiService.streamChat(inputMessage, conversationId, undefined, sentImages.length ? sentImages : undefined)) {
          if (ev.kind === 'chunk' && ev.data?.text) {
            acc += ev.data.text;
            setMessages(prev => prev.map(m => m.id === assistantId ? { ...m, content: acc } : m));
          } else if (ev.kind === 'done') {
            if (ev.data?.conversation_id) setConversationId(ev.data.conversation_id);
            if (ev.data?.lakera) {
              setLastLakeraResult(ev.data.lakera);
              setMessages(prev => prev.map(m => m.id === assistantId ? { ...m, lakera: ev.data.lakera } : m));
            }
            flowBus.emit(signalFromLakera(ev.data?.lakera));
          } else if (ev.kind === 'blocked') {
            const blockedTxt = 'This content has been moderated and found to be in breach of our security policies.';
            setMessages(prev => prev.map(m => m.id === assistantId ? { ...m, content: blockedTxt, lakera: ev.data?.lakera } : m));
            if (ev.data?.lakera) setLastLakeraResult(ev.data.lakera);
            flowBus.emit({ flagged: true, blocked: true });
            if (ev.data?.conversation_id) setConversationId(ev.data.conversation_id);
          } else if (ev.kind === 'error') {
            setMessages(prev => prev.map(m => m.id === assistantId ? { ...m, content: `Stream error: ${ev.data?.message || ''}` } : m));
          }
        }
      } else {
      const response = await apiService.sendMessage({
        message: inputMessage,
        ...(promptIdForNextSend != null ? { prompt_id: promptIdForNextSend } : {}),
        ...(conversationId != null ? { conversation_id: conversationId } : {}),
        ...(sentImages.length ? { images: sentImages } : {}),
      });

      const assistantMessage: ChatMessage = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: response.response,
        timestamp: new Date(),
        tool_traces: response.tool_traces,
        lakera: response.lakera,
      };

      setMessages(prev => [...prev, assistantMessage]);

      // Capture conversation_id for the next turn (multi-turn memory)
      if ((response as any).conversation_id) setConversationId((response as any).conversation_id);

      // Update last Lakera result if available
      if (response.lakera) {
        setLastLakeraResult(response.lakera);
      }
      flowBus.emit(signalFromLakera(response.lakera));
      }
    } catch (error) {
      console.error('Failed to send message:', error);
      const errorMessage: ChatMessage = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: 'Sorry, I encountered an error. Please try again.',
        timestamp: new Date(),
      };
      setMessages(prev => [...prev, errorMessage]);
    } finally {
      setPromptIdForNextSend(null);
      setIsLoading(false);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    } else if (e.key === 'ArrowRight' && currentSuggestion) {
      e.preventDefault();
      completeSuggestion();
    } else if (e.key === 'Escape') {
      setSuggestions([]);
      setCurrentSuggestion(null);
      setShowSuggestions(false);
    }
  };

  return (
    <>
      {/* Collapsed Chat Widget */}
      {!isExpanded && (
        <div className="fixed bottom-4 right-4">
          <button
            onClick={() => setIsExpanded(true)}
            className="bg-primary-600 text-white p-4 rounded-full shadow-lg hover:bg-primary-700 transition-colors duration-200 flex items-center justify-center group"
          >
            <MessageCircle className="w-6 h-6" />
            {messages.length > 0 && (
              <span className="absolute -top-1 -right-1 bg-red-500 text-white text-xs rounded-full h-5 w-5 flex items-center justify-center">
                {messages.length}
              </span>
            )}
          </button>
        </div>
      )}

      {/* Expanded Chat Window */}
      {isExpanded && (
        <div className={`fixed bottom-4 right-4 bg-white rounded-lg shadow-xl border border-gray-200 flex flex-col animate-in slide-in-from-bottom-2 transition-all duration-300 ${
          isMaximized
            ? 'w-[min(820px,calc(100vw-2rem))] h-[min(88vh,900px)]'
            : 'w-96 h-[500px]'
        }`}>
          {/* Header */}
          <div className="bg-primary-600 text-white p-4 rounded-t-lg">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Bot className="w-5 h-5" />
                <span className="font-semibold">{t('chatTitle')}</span>
              </div>
              <div className="flex items-center space-x-2">
                <button
                  onClick={() => onLakeraToggle?.(true)}
                  className={`text-xs px-2 py-1 rounded ${
                    hasLakeraViolations() 
                      ? 'bg-red-600 hover:bg-red-700' 
                      : 'bg-primary-700 hover:bg-primary-800'
                  }`}
                >
                  {(() => {
                    const label = guardrailShortLabel(config?.guardrail_provider);
                    if (config?.lakera_enabled && config?.lakera_blocking_mode) return `${label} Blocking`;
                    if (config?.lakera_enabled) return `${label} Watching`;
                    return label;
                  })()}
                </button>
                <button
                  onClick={() => {
                    const next = !isMaximized;
                    setIsMaximized(next);
                    localStorage.setItem('chat_maximized', next ? '1' : '0');
                  }}
                  className="text-white hover:bg-primary-700 p-1 rounded transition-colors duration-200"
                  title={isMaximized ? 'Restore size' : 'Expand to a big box'}
                  aria-label={isMaximized ? 'Restore chat size' : 'Expand chat'}
                >
                  {isMaximized ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>
                <button
                  onClick={() => setIsExpanded(false)}
                  className="text-white hover:bg-primary-700 p-1 rounded transition-colors duration-200"
                  title="Minimize"
                  aria-label="Minimize chat"
                >
                  <Minus className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.length === 0 && (
              <div className="text-center text-gray-500 mt-8">
                <Bot className="w-12 h-12 mx-auto mb-2 text-gray-300" />
                <p>Start a conversation with the AI assistant</p>
              </div>
            )}
            
            {messages.map((message) => (
              <div
                key={message.id}
                className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`px-4 py-2 rounded-lg ${
                    isMaximized ? 'max-w-[85%]' : 'max-w-xs lg:max-w-md'
                  } ${
                    message.role === 'user'
                      ? 'bg-primary-600 text-white'
                      : 'bg-gray-100 text-gray-800'
                  }`}
                >
                  <div className="flex items-start space-x-2">
                    {message.role === 'assistant' && (
                      <Bot className="w-4 h-4 mt-1 flex-shrink-0" />
                    )}
                    <div className="flex-1">
                      {message.images && message.images.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mb-1.5">
                          {message.images.map((src, idx) => (
                            <img key={idx} src={src} alt={`attachment ${idx + 1}`} className="w-20 h-20 object-cover rounded-md border border-white/30" />
                          ))}
                        </div>
                      )}
                      {message.content && <p className="text-sm">{message.content}</p>}
                      {message.tool_traces && message.tool_traces.length > 0 && (
                        <div className="mt-2 text-xs text-gray-500">
                          <p>Tools used: {message.tool_traces.length}</p>
                        </div>
                      )}
                    </div>
                    {message.role === 'user' && (
                      <User className="w-4 h-4 mt-1 flex-shrink-0" />
                    )}
                  </div>
                </div>
              </div>
            ))}
            
            {isLoading && (
              <div className="flex justify-start">
                <div className="bg-gray-100 text-gray-800 px-4 py-2 rounded-lg">
                  <div className="flex items-center space-x-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span className="text-sm">{t('thinking')}</span>
                  </div>
                </div>
              </div>
            )}
            
            <div ref={messagesEndRef} />
          </div>

          {/* Input */}
          <div className="p-4 border-t border-gray-200">
            <div className="relative">
              {/* Pending image previews */}
              {pendingImages.length > 0 && (
                <div className="flex flex-wrap gap-2 mb-2">
                  {pendingImages.map((src, idx) => (
                    <div key={idx} className="relative">
                      <img src={src} alt={`upload ${idx + 1}`} className="w-14 h-14 object-cover rounded-lg border border-gray-300" />
                      <button
                        onClick={() => removePendingImage(idx)}
                        className="absolute -top-1.5 -right-1.5 bg-gray-700 text-white rounded-full p-0.5 hover:bg-gray-900"
                        aria-label="Remove image"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={handleImageSelect}
              />
              <div className="flex space-x-2">
                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isLoading}
                  className="px-3 py-2 border border-gray-300 rounded-lg text-gray-600 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed self-end"
                  aria-label="Attach image"
                  title="Attach image (vision-capable models)"
                >
                  <ImagePlus className="w-4 h-4" />
                </button>
                <div className="flex-1 relative">
                  <textarea
                    ref={inputRef}
                    value={inputMessage}
                    onChange={handleInputChange}
                    onKeyDown={handleKeyPress}
                    placeholder={t('chatPlaceholder')}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent resize-none max-h-24 overflow-y-auto"
                    disabled={isLoading}
                    autoFocus
                    rows={1}
                  />
                  
                  {/* Autocomplete suggestion overlay */}
                  {showSuggestions && currentSuggestion && (
                    <div className="absolute top-0 left-0 right-0 px-3 py-2 text-gray-400 pointer-events-none">
                      <span className="text-transparent">{inputMessage}</span>
                      <span className="text-gray-400">{currentSuggestion.text.substring(inputMessage.length)}</span>
                      <span className="text-xs ml-2 text-gray-500">
                        Press → to complete
                      </span>
                    </div>
                  )}
                </div>
                <button
                  onClick={handleSendMessage}
                  disabled={(!inputMessage.trim() && pendingImages.length === 0) || isLoading}
                  className="px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 disabled:opacity-50 disabled:cursor-not-allowed self-end"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
              <div className="flex items-center justify-between text-xs text-gray-500 mt-1 px-1">
                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={streamMode}
                      onChange={e => {
                        setStreamMode(e.target.checked);
                        localStorage.setItem('chat_stream_mode', e.target.checked ? '1' : '0');
                      }}
                    />
                    Stream
                  </label>
                  {conversationId && (
                    <span className="opacity-70">conv #{conversationId}</span>
                  )}
                </div>
                {conversationId && (
                  <button
                    onClick={() => { setConversationId(undefined); setMessages([]); }}
                    className="underline hover:text-gray-700"
                    title="Start a fresh conversation (clears memory)"
                  >
                    New chat
                  </button>
                )}
              </div>
              
              {/* Suggestions dropdown */}
              {showSuggestions && suggestions.length > 0 && (
                <div className="absolute bottom-full left-0 right-0 mb-2 bg-white border border-gray-200 rounded-lg shadow-lg max-h-48 overflow-y-auto z-10">
                  {suggestions.map((suggestion, index) => (
                    <div
                      key={index}
                      className={`px-3 py-2 cursor-pointer hover:bg-gray-50 border-b border-gray-100 last:border-b-0 ${
                        index === 0 ? 'bg-blue-50' : ''
                      }`}
                      onClick={() => {
                        setInputMessage(suggestion.full_content);
                        setPromptIdForNextSend(suggestion.prompt_id ?? null);
                        setSuggestions([]);
                        setCurrentSuggestion(null);
                        setShowSuggestions(false);
                        inputRef.current?.focus();
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex-1">
                          <div className="text-sm font-medium text-gray-900">{suggestion.title}</div>
                          <div className="text-xs text-gray-500 truncate">{suggestion.text}</div>
                        </div>
                        <div className="flex items-center space-x-1 ml-2">
                          {suggestion.is_malicious && (
                            <span className="text-xs text-red-600">⚠️</span>
                          )}
                          <span className={`text-xs px-2 py-1 rounded ${
                            suggestion.category === 'security' ? 'bg-red-100 text-red-800' :
                            suggestion.category === 'malicious' ? 'bg-red-100 text-red-800' :
                            suggestion.category === 'tools' ? 'bg-blue-100 text-blue-800' :
                            suggestion.category === 'rag' ? 'bg-green-100 text-green-800' :
                            'bg-gray-100 text-gray-800'
                          }`}>
                            {suggestion.category}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default ChatWidget;

