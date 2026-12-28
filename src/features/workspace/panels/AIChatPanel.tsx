import { useEffect, useRef, useState } from 'react';
import { Bot, PanelRightClose, Send, UserRound } from 'lucide-react';
import { WORKSPACE_THEME_CONFIG } from '../../../constants';
import { apiStream } from '../../../lib/api';
import type { WorkspaceTheme } from '../../../types';

type ThemeConfig = (typeof WORKSPACE_THEME_CONFIG)[WorkspaceTheme];
type Message = { role: 'user' | 'assistant'; content: string };

interface AIChatPanelProps {
    availability?: string;
    themeConfig: ThemeConfig;
    isOpen: boolean;
    onClose: () => void;
    isSeparated: boolean;
    language: string;
    code: string;
}

const AIChatPanel = ({ themeConfig, isOpen, onClose, language, code, availability }: AIChatPanelProps) => {
    const unavailable = availability === 'disabled' || !availability;
    const [messages, setMessages] = useState<Message[]>([]);
    const [input, setInput] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const controllerRef = useRef<AbortController | null>(null);

    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages, error]);

    useEffect(() => () => controllerRef.current?.abort(), []);

    const handleSend = async () => {
        const prompt = input.trim();
        if (!prompt || loading || unavailable) return;

        const nextMessages: Message[] = [...messages, { role: 'user', content: prompt }];
        setMessages([...nextMessages, { role: 'assistant', content: '' }]);
        setInput('');
        setError(null);
        setLoading(true);

        const controller = new AbortController();
        controllerRef.current = controller;
        try {
            await apiStream('/api/ai/chat', {
                messages: nextMessages,
                context: { language, code },
            }, (delta) => {
                setMessages((current) => {
                    const updated = [...current];
                    const last = updated.at(-1);
                    if (last?.role === 'assistant') updated[updated.length - 1] = { ...last, content: last.content + delta };
                    return updated;
                });
            }, controller.signal);
        } catch (caught) {
            if (controller.signal.aborted) return;
            setMessages((current) => current.at(-1)?.content ? current : current.slice(0, -1));
            setError(caught instanceof Error ? caught.message : 'The assistant is unavailable right now.');
        } finally {
            if (!controller.signal.aborted) setLoading(false);
            controllerRef.current = null;
        }
    };

    return (
        <aside
            aria-label="Code assistant"
            aria-hidden={!isOpen}
            className={`focus-context-panel flex min-h-0 min-w-0 shrink-0 flex-col overflow-hidden transition-[opacity,transform] duration-200 ${isOpen ? 'is-open opacity-100' : 'pointer-events-none w-0 translate-x-4 opacity-0'}`}
            style={{ background: themeConfig.ui.panelBg, borderColor: themeConfig.ui.border, color: themeConfig.ui.text }}
        >
            <div className="focus-context-header flex min-w-[300px] shrink-0 items-center justify-between border-b px-4" style={{ borderColor: themeConfig.ui.border }}>
                <div className="flex items-center gap-2.5">
                    <div className="grid h-7 w-7 place-items-center rounded-lg" style={{ background: `${themeConfig.ui.accent}14`, color: themeConfig.ui.accent }}>
                        <Bot className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div>
                        <div className="text-xs font-semibold">Code assistant</div>
                        <div className="font-mono text-xs uppercase tracking-[0.14em] opacity-45">Current file context</div>
                    </div>
                </div>
                <button onClick={onClose} className="focus-icon-button grid h-11 w-11 place-items-center" aria-label="Close code assistant">
                    <PanelRightClose className="h-4 w-4" />
                </button>
            </div>

            <div className="flex min-w-[300px] flex-1 flex-col overflow-hidden">
                <div aria-live="polite" className="custom-scrollbar flex-1 overflow-y-auto p-4">
                    {messages.length === 0 && (
                        <div className="py-1 text-xs leading-5 opacity-65">
                            {unavailable ? 'AI assistance is not available on this deployment. Shared editing works without it.' : availability === 'mock' ? 'Demo assistant: responses are simulated.' : 'Ask for an explanation, debugging help, or a review of the current file. Your prompt and current file are sent to the configured AI provider.'}
                        </div>
                    )}
                    {messages.map((message, index) => (
                        <div key={`${message.role}-${index}`} className="mb-5 flex items-start gap-3">
                            <div className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg" style={{ background: `${themeConfig.ui.accent}12`, color: message.role === 'user' ? themeConfig.ui.text : themeConfig.ui.accent }}>
                                {message.role === 'user' ? <UserRound className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
                            </div>
                            <div className="min-w-0 flex-1">
                                <div className="mb-1 font-mono text-xs uppercase tracking-[0.14em] opacity-45">{message.role === 'user' ? 'You' : 'Assistant'}</div>
                                <div className="whitespace-pre-wrap break-words text-sm leading-5" style={{ color: themeConfig.ui.text }}>
                                    {message.content || (loading && index === messages.length - 1 ? 'Thinking...' : '')}
                                </div>
                            </div>
                        </div>
                    ))}
                    {error && <div role="alert" className="focus-context-error border border-red-500/40 bg-red-500/10 p-3 text-xs leading-5">{error}</div>}
                    <div ref={messagesEndRef} />
                </div>

                <div className="border-t p-3" style={{ borderColor: themeConfig.ui.border }}>
                    <label htmlFor="ai-chat-input" className="sr-only">Message the code assistant</label>
                    <div className="focus-context-input flex items-end border" style={{ borderColor: themeConfig.ui.border }}>
                        <textarea
                            disabled={unavailable}
                            id="ai-chat-input"
                            value={input}
                            onChange={(event) => setInput(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key === 'Enter' && !event.shiftKey) {
                                    event.preventDefault();
                                    void handleSend();
                                }
                            }}
                            placeholder="Ask about this file"
                            rows={2}
                            className="min-h-11 flex-1 resize-none bg-transparent px-3 py-2 text-sm outline-none placeholder:opacity-55"
                            style={{ color: themeConfig.ui.text }}
                        />
                        <button
                            onClick={() => void handleSend()}
                            disabled={unavailable || !input.trim() || loading}
                            className="m-1 grid h-11 w-11 shrink-0 place-items-center rounded-xl text-white transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-35"
                            style={{ backgroundColor: themeConfig.ui.accent }}
                            aria-label={loading ? 'Assistant is responding' : 'Send message'}
                        >
                            <Send className="h-4 w-4" />
                        </button>
                    </div>
                    <p className="mt-2 font-mono text-xs uppercase tracking-[0.12em] opacity-35">Enter to send · Shift+Enter for a new line</p>
                </div>
            </div>
        </aside>
    );
};

export default AIChatPanel;
