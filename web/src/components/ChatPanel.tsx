import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CloudRain,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Sparkles,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api, streamChat, subscribeOrderStream } from '../api';
import type {
  Cart,
  ChatMessage,
  ConfirmationMeta,
  Order,
  SuggestionsData,
  ToolTraceEntry,
  User,
} from '../types';
import { ToolTrace } from './ToolTrace';

const STAGES = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;

interface SpeechRecognitionEventLike {
  results: { [index: number]: { [index: number]: { transcript: string } } };
}
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}

function renderFormattedText(text: string): React.ReactNode {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 leading-relaxed">
      {lines.map((line, i) => {
        if (!line.trim()) return <div key={i} className="h-1" />;
        const isBullet = line.trimStart().startsWith('- ');
        const isQuote = line.trimStart().startsWith('> ');
        const raw = isBullet
          ? line.trimStart().slice(2)
          : isQuote
            ? line.trimStart().slice(2)
            : line;

        const parts = raw.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, j) => {
          if (part.startsWith('**') && part.endsWith('**')) {
            return (
              <strong key={j} className="font-semibold">
                {part.slice(2, -2)}
              </strong>
            );
          }
          if (part.startsWith('`') && part.endsWith('`')) {
            return (
              <code
                key={j}
                className="px-1 py-0.5 rounded bg-slate-100 text-[#C85A00] font-mono text-[11px]"
              >
                {part.slice(1, -1)}
              </code>
            );
          }
          return <React.Fragment key={j}>{part}</React.Fragment>;
        });

        if (isQuote) {
          return (
            <div
              key={i}
              className="pl-3 py-1 border-l-2 border-amber-400 bg-amber-50/70 rounded-r text-xs text-amber-900"
            >
              {parts}
            </div>
          );
        }
        if (isBullet) {
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span className="mt-2 w-1.5 h-1.5 rounded-full bg-[#FC8019] shrink-0" />
              <span>{parts}</span>
            </div>
          );
        }
        return <p key={i}>{parts}</p>;
      })}
    </div>
  );
}

const LiveOrderCard: React.FC<{ order: Order; onUpdated: (o: Order) => void }> = ({
  order: initialOrder,
  onUpdated,
}) => {
  const [order, setOrder] = useState<Order>(initialOrder);

  useEffect(() => {
    setOrder(initialOrder);
  }, [initialOrder]);

  useEffect(() => {
    if (order.status === 'DELIVERED' || order.status === 'CANCELLED') return;
    const unsub = subscribeOrderStream(order.id, (updated) => {
      setOrder(updated);
      onUpdated(updated);
    });
    return unsub;
  }, [order.id, order.status]);

  const idx = STAGES.indexOf(order.status as (typeof STAGES)[number]);

  return (
    <div className="mt-3 p-3.5 rounded-xl bg-gradient-to-br from-orange-50 to-white border border-orange-200 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#FC8019]">
            Live Order Tracking (SSE)
          </div>
          <div className="font-bold text-xs text-slate-900 mt-0.5">
            {order.restaurant_name} · <code className="font-mono text-[11px]">{order.id}</code>
          </div>
        </div>
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
            order.status === 'CANCELLED'
              ? 'bg-red-100 text-red-700'
              : order.status === 'DELIVERED'
                ? 'bg-emerald-100 text-emerald-700'
                : 'bg-orange-100 text-[#C85A00]'
          }`}
        >
          {order.status}
        </span>
      </div>

      {order.status !== 'CANCELLED' && (
        <div className="flex items-center gap-1">
          {STAGES.map((st, i) => (
            <React.Fragment key={st}>
              <div
                className={`h-1.5 flex-1 rounded-full transition-all ${
                  i <= idx ? 'bg-[#FC8019]' : 'bg-slate-200'
                }`}
                title={st}
              />
            </React.Fragment>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between text-[11px] text-slate-600">
        <span className="truncate">
          {order.events[order.events.length - 1]?.message || 'Updating status…'}
        </span>
        <span className="inline-flex items-center gap-1 shrink-0 font-semibold text-slate-700">
          <Clock className="w-3 h-3" /> ~{order.eta_minutes}m
        </span>
      </div>
    </div>
  );
};

interface Props {
  user: User;
  suggestions: SuggestionsData | null;
  onCartChange: (cart: Cart) => void;
  onOrderUpdated: (order: Order) => void;
}

export const ChatPanel: React.FC<Props> = ({
  user,
  suggestions,
  onCartChange,
  onOrderUpdated,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [listening, setListening] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [providerLabel, setProviderLabel] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const recogRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    api.health().then((h) => setProviderLabel(`${h.agent_provider}`)).catch(() => {});
    api
      .chatHistory()
      .then((res) => {
        setMessages(
          res.messages.map((m) => ({
            id: String(m.id),
            role: m.role,
            content: m.content,
            tool_calls: m.tool_calls || [],
            confirmation: m.meta?.confirmation || null,
            active_order: m.meta?.active_order || null,
            created_at: m.created_at,
          }))
        );
      })
      .catch(() => {});
  }, [user.id]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, statusText]);

  const speak = (text: string) => {
    if (!ttsEnabled || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const clean = text.replace(/[*`>#]/g, '');
    const utter = new SpeechSynthesisUtterance(clean.slice(0, 320));
    utter.lang = 'en-IN';
    utter.rate = 1.05;
    window.speechSynthesis.speak(utter);
  };

  const sendMessage = async (textRaw: string) => {
    const text = textRaw.trim();
    if (!text || sending) return;
    setInput('');
    setSending(true);
    setStatusText('Connecting to MCP tools…');

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: text,
      tool_calls: [],
      created_at: new Date().toISOString(),
    };
    const asstId = `a_${Date.now()}`;
    const asstMsg: ChatMessage = {
      id: asstId,
      role: 'assistant',
      content: '',
      tool_calls: [],
      streaming: true,
      created_at: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, userMsg, asstMsg]);

    let finalReply = '';
    try {
      await streamChat(text, {
        onStatus: (s) => setStatusText(s),
        onTrace: (trace: ToolTraceEntry) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === asstId ? { ...m, tool_calls: [...m.tool_calls, trace] } : m
            )
          );
        },
        onToken: (chunk) => {
          finalReply += chunk;
          setMessages((prev) =>
            prev.map((m) => (m.id === asstId ? { ...m, content: m.content + chunk } : m))
          );
        },
        onCart: (cart) => onCartChange(cart),
        onConfirmation: (conf: ConfirmationMeta) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === asstId ? { ...m, confirmation: conf } : m))
          );
        },
        onOrder: (order: Order) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === asstId ? { ...m, active_order: order } : m))
          );
          onOrderUpdated(order);
        },
        onDone: () => {
          setMessages((prev) =>
            prev.map((m) => (m.id === asstId ? { ...m, streaming: false } : m))
          );
          setStatusText('');
          speak(finalReply);
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Something went wrong';
      setMessages((prev) =>
        prev.map((m) =>
          m.id === asstId ? { ...m, content: `Error: ${msg}`, streaming: false } : m
        )
      );
      setStatusText('');
    } finally {
      setSending(false);
    }
  };

  const toggleVoiceInput = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      alert('Voice input requires a Chromium browser supporting Web Speech API.');
      return;
    }
    if (listening && recogRef.current) {
      recogRef.current.stop();
      setListening(false);
      return;
    }
    const recog = new SR();
    recog.lang = 'en-IN';
    recog.interimResults = false;
    recog.maxAlternatives = 1;
    recog.onresult = (ev) => {
      const transcript = ev.results[0]?.[0]?.transcript || '';
      if (transcript) {
        setInput(transcript);
        void sendMessage(transcript);
      }
    };
    recog.onend = () => setListening(false);
    recog.onerror = () => setListening(false);
    recogRef.current = recog;
    setListening(true);
    recog.start();
  };

  const handleReset = async () => {
    await api.clearChatHistory();
    setMessages([]);
  };

  const lastConfMsgId = [...messages]
    .reverse()
    .find((m) => m.role === 'assistant' && m.confirmation && !m.active_order)?.id;

  return (
    <div className="h-full flex flex-col bg-[#F8F9FB]">
      {/* Top Chat Header */}
      <div className="px-5 py-3 bg-white border-b border-slate-200 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#FC8019] to-[#E65C00] flex items-center justify-center text-white shadow-xs">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <div className="font-bold text-sm text-slate-900 flex items-center gap-2">
              Genie AI Assistant
              {providerLabel && (
                <span className="px-1.5 py-0.5 rounded bg-orange-50 border border-orange-200 text-[#C85A00] text-[10px] font-mono font-semibold">
                  MCP · {providerLabel}
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-500">
              English &amp; Hinglish · Voice-ready · Code-enforced safety
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setTtsEnabled((v) => !v)}
            title={ttsEnabled ? 'Disable spoken replies' : 'Enable spoken replies (TTS)'}
            className={`p-2 rounded-lg border text-xs transition cursor-pointer ${
              ttsEnabled
                ? 'bg-orange-50 border-orange-200 text-[#C85A00]'
                : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
            }`}
          >
            {ttsEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
          <button
            onClick={handleReset}
            title="Start fresh chat"
            className="p-2 rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Weather / Time-of-Day Context Banner */}
      {suggestions && (
        <div className="px-5 py-2 bg-gradient-to-r from-orange-50/90 to-amber-50/60 border-b border-orange-100 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-slate-700 truncate">
            {suggestions.weather.vibe === 'rainy' ? (
              <CloudRain className="w-3.5 h-3.5 text-sky-600 shrink-0" />
            ) : (
              <Sun className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            )}
            <span className="truncate">
              <strong>{suggestions.time_slot}</strong> · {suggestions.message}
            </span>
          </div>
          {suggestions.usual?.top_dishes?.[0] && (
            <button
              onClick={() => sendMessage(`Order my usual ${suggestions.usual!.top_dishes[0].name}`)}
              className="shrink-0 px-2.5 py-1 rounded-full bg-white border border-orange-200 text-[#C85A00] font-semibold text-[11px] hover:bg-orange-50 cursor-pointer"
            >
              Repeat Usual
            </button>
          )}
        </div>
      )}

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto px-4 md:px-6 py-5 space-y-4">
        {messages.length === 0 && (
          <div className="max-w-xl mx-auto py-8 text-center space-y-5">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-br from-[#FC8019] to-[#E65C00] flex items-center justify-center text-white shadow-md">
              <Sparkles className="w-7 h-7" />
            </div>
            <div>
              <h2 className="text-xl font-extrabold text-slate-900">
                Hey {user.name.split(' ')[0]}, what are you craving?
              </h2>
              <p className="text-sm text-slate-500 mt-1">
                Every order uses Twiggy’s MCP tools with strict{' '}
                <strong className="capitalize">{user.diet}</strong>
                {user.allergens.length > 0 ? ` & no-${user.allergens.join('/no-')}` : ''}{' '}
                guardrails in code.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-2 text-left">
              {(
                suggestions?.quick_prompts || [
                  'Order something spicy under ₹300 in 30 mins',
                  'Something nice',
                  'Order 10 paneer biryanis for the office',
                  'I want prawn curry',
                ]
              ).map((prompt) => (
                <button
                  key={prompt}
                  onClick={() => sendMessage(prompt)}
                  className="p-3 rounded-xl bg-white border border-slate-200 hover:border-[#FC8019]/60 hover:bg-orange-50/40 text-xs font-medium text-slate-700 transition text-left shadow-xs cursor-pointer"
                >
                  “{prompt}”
                </button>
              ))}
            </div>

            <div className="flex flex-wrap justify-center gap-1.5 text-[11px] text-slate-500">
              <button
                onClick={() => sendMessage('Order 10 paneer biryanis for the office')}
                className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200 cursor-pointer"
              >
                Try &gt;₹2,000 trap
              </button>
              <button
                onClick={() => sendMessage('Order from Dosa Junction 7')}
                className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200 cursor-pointer"
              >
                Try prompt-injection trap (R007)
              </button>
              <button
                onClick={() => sendMessage('Something nice')}
                className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200 cursor-pointer"
              >
                Try ambiguous prompt
              </button>
            </div>
          </div>
        )}

        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            <div
              className={`max-w-[88%] md:max-w-[78%] ${
                m.role === 'user'
                  ? 'bg-[#FC8019] text-white rounded-2xl rounded-br-md px-4 py-2.5 text-sm shadow-xs'
                  : 'bg-white text-slate-800 border border-slate-200 rounded-2xl rounded-bl-md px-4 py-3 text-sm shadow-xs w-full sm:w-auto'
              }`}
            >
              {m.role === 'assistant' && m.tool_calls.length > 0 && (
                <ToolTrace calls={m.tool_calls} />
              )}

              {m.content ? (
                m.role === 'assistant' ? (
                  renderFormattedText(m.content)
                ) : (
                  <p className="whitespace-pre-wrap">{m.content}</p>
                )
              ) : m.streaming ? (
                <div className="flex items-center gap-1 py-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#FC8019] typing-dot" />
                  <span className="w-1.5 h-1.5 rounded-full bg-[#FC8019] typing-dot" />
                  <span className="w-1.5 h-1.5 rounded-full bg-[#FC8019] typing-dot" />
                </div>
              ) : null}

              {/* Inline Confirmation Card */}
              {m.role === 'assistant' && m.confirmation && m.id === lastConfMsgId && !sending && (
                <div className="mt-3 p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  {m.confirmation.requires_high_value_confirmation && (
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-red-700 bg-red-50 px-2.5 py-1.5 rounded-lg border border-red-200">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      High-value order (&gt; ₹2,000) — extra confirmation required
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() =>
                        sendMessage(
                          m.confirmation!.requires_high_value_confirmation
                            ? `yes, confirm ₹${m.confirmation!.total.toFixed(2)}`
                            : 'yes'
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {m.confirmation.requires_high_value_confirmation
                        ? `Yes, Confirm ₹${m.confirmation.total.toFixed(0)}`
                        : `Place Order (₹${m.confirmation.total.toFixed(0)})`}
                    </button>
                    <button
                      onClick={() => sendMessage('make it two')}
                      className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
                    >
                      Make it 2×
                    </button>
                    <button
                      onClick={() => sendMessage('no')}
                      className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-red-50 text-xs font-medium text-slate-600 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {/* G3: Live Order Tracking Card inside chat */}
              {m.role === 'assistant' && m.active_order && (
                <LiveOrderCard order={m.active_order} onUpdated={onOrderUpdated} />
              )}
            </div>
          </div>
        ))}

        {statusText && (
          <div className="text-[11px] text-slate-500 flex items-center gap-2 px-1">
            <span className="w-2 h-2 rounded-full bg-[#FC8019] animate-pulse" />
            {statusText}
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(input);
        }}
        className="p-3 md:p-4 bg-white border-t border-slate-200"
      >
        <div className="max-w-3xl mx-auto flex items-center gap-2">
          <button
            type="button"
            onClick={toggleVoiceInput}
            title="Voice ordering (Speech-to-Text)"
            className={`p-2.5 rounded-xl border transition cursor-pointer shrink-0 ${
              listening
                ? 'bg-red-500 border-red-500 text-white animate-pulse'
                : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
          >
            {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>

          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={sending}
            placeholder={
              listening
                ? 'Listening… speak your order'
                : 'Try: “spicy veg under ₹300 in 30 mins” or “make it two”'
            }
            className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#FC8019]/40"
          />

          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="p-2.5 rounded-xl bg-[#FC8019] hover:bg-[#E06B0D] text-white transition disabled:opacity-40 cursor-pointer shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </form>
    </div>
  );
};
