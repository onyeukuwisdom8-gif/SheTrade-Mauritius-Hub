import { useState, useEffect, useRef } from 'react';
import { MessageCircle, X, Send, Headphones } from 'lucide-react';

interface Message {
  id: number;
  sender: 'user' | 'agent';
  text: string;
  time: string;
}

function nowTime() {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

let msgId = 0;

export default function LiveChat() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [typing, setTyping] = useState(false);
  const [mounted, setMounted] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Entrance animation after mount
  useEffect(() => {
    const t = setTimeout(() => setMounted(true), 300);
    return () => clearTimeout(t);
  }, []);

  // Seed greeting when first opened
  useEffect(() => {
    if (open && messages.length === 0) {
      setMessages([
        {
          id: ++msgId,
          sender: 'agent',
          text: "Welcome to SheTrade. Live chat is not available right now. Please use the contact form or email support@shetrade.com and our team will get back to you.",
          time: nowTime(),
        },
      ]);
    }
  }, [open, messages.length]);

  // Auto-scroll to bottom on new message
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, typing]);

  const sendMessage = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;

    const userMsg: Message = { id: ++msgId, sender: 'user', text: trimmed, time: nowTime() };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');

    setTyping(true);
    setTimeout(() => {
      setTyping(false);
      setMessages((prev) => [
        ...prev,
        { id: ++msgId, sender: 'agent', text: "Live chat is not available. Please email support@shetrade.com or use the contact form and our team will respond as soon as possible.", time: nowTime() },
      ]);
    }, 800);
  };

  return (
    <>
      {/* ── Chat panel ── */}
      {open && (
        <div
          className="fixed z-[60] w-[calc(100vw-2.5rem)] sm:w-[380px] right-5 bottom-24 sm:bottom-24 animate-[fade-up_0.25s_ease-out]"
          style={{ maxWidth: '380px' }}
        >
          <div className="bg-surface-3 rounded-2xl border border-border shadow-2xl overflow-hidden flex flex-col" style={{ height: 'min(520px, calc(100vh - 130px))' }}>
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3.5 bg-gradient-to-r from-navy-900 to-navy-800 border-b border-gold-500/20">
              <div className="flex items-center gap-3">
                <div className="relative">
                  <div className="w-10 h-10 rounded-full bg-gradient-to-br from-gold-300 to-gold-500 flex items-center justify-center">
                    <Headphones className="w-5 h-5 text-navy-950" />
                  </div>
                  <span className="absolute bottom-0 right-0 w-3 h-3 bg-bull rounded-full border-2 border-navy-900"></span>
                </div>
                <div>
                  <div className="text-sm font-bold text-white">SheTrade Support</div>
                  <div className="text-[11px] text-bull flex items-center gap-1">
                    <span className="w-1.5 h-1.5 bg-bull rounded-full"></span> Online now
                  </div>
                </div>
              </div>
              <button
                onClick={() => setOpen(false)}
                className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10 transition-colors"
                aria-label="Close chat"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Messages */}
            <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-3 bg-surface-2">
              {messages.map((msg) => (
                <div key={msg.id} className={`flex ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[80%] px-3.5 py-2.5 rounded-2xl text-sm leading-relaxed ${
                      msg.sender === 'user'
                        ? 'bg-gradient-to-br from-gold-300 to-gold-500 text-navy-950 rounded-br-md font-medium'
                        : 'bg-surface-3 text-ink border border-border rounded-bl-md'
                    }`}
                  >
                    <p>{msg.text}</p>
                    <p className={`text-[10px] mt-1 ${msg.sender === 'user' ? 'text-navy-950/50' : 'text-ink-soft/40'}`}>{msg.time}</p>
                  </div>
                </div>
              ))}
              {typing && (
                <div className="flex justify-start">
                  <div className="bg-surface-3 border border-border rounded-2xl rounded-bl-md px-4 py-3 flex items-center gap-1.5">
                    <span className="w-2 h-2 bg-ink-soft/40 rounded-full animate-bounce" style={{ animationDelay: '0ms' }}></span>
                    <span className="w-2 h-2 bg-ink-soft/40 rounded-full animate-bounce" style={{ animationDelay: '150ms' }}></span>
                    <span className="w-2 h-2 bg-ink-soft/40 rounded-full animate-bounce" style={{ animationDelay: '300ms' }}></span>
                  </div>
                </div>
              )}
            </div>

            {/* Quick replies removed — live chat is not available */}

            {/* Input */}
            <div className="px-3 py-3 bg-surface-3 border-t border-border">
              <form
                onSubmit={(e) => { e.preventDefault(); sendMessage(input); }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Type your message..."
                  className="flex-1 px-3.5 py-2.5 text-sm rounded-xl border border-border bg-surface text-ink placeholder-ink-soft/30 outline-none focus:border-gold-500/50 transition-colors"
                />
                <button
                  type="submit"
                  disabled={!input.trim()}
                  className="flex-shrink-0 w-10 h-10 rounded-xl bg-gradient-to-br from-gold-300 to-gold-500 text-navy-950 flex items-center justify-center hover:shadow-lg hover:shadow-gold-500/25 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                  aria-label="Send message"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* ── Floating toggle button ── */}
      <button
        onClick={() => setOpen((v) => !v)}
        className="fixed right-5 bottom-5 sm:right-6 sm:bottom-6 z-[60] flex items-center gap-2.5 pl-3.5 pr-4 py-3.5 rounded-full bg-gradient-to-br from-gold-300 to-gold-500 text-navy-950 shadow-xl hover:shadow-2xl hover:shadow-gold-500/30 transition-all duration-300 hover:scale-105 group"
        style={{
          opacity: mounted ? 1 : 0,
          transform: mounted ? 'translateY(0)' : 'translateY(20px)',
          transition: 'opacity 0.5s ease, transform 0.5s ease',
        }}
        aria-label={open ? 'Close live chat' : 'Open live chat'}
      >
        {open ? (
          <X className="w-5 h-5" strokeWidth={2.5} />
        ) : (
          <>
            <MessageCircle className="w-5 h-5" strokeWidth={2.5} />
            <span className="hidden sm:inline text-sm font-bold">Live Chat</span>
          </>
        )}
        {!open && (
          <span className="absolute -top-1 -right-1 flex h-4 w-4">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-bull opacity-75"></span>
            <span className="relative inline-flex rounded-full h-4 w-4 bg-bull border-2 border-gold-300"></span>
          </span>
        )}
      </button>
    </>
  );
}
