import { useEffect, useState, useCallback, useRef } from 'react';
import { Mail, Send, MessageSquare, Loader2, X } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import { DashboardErrorState, DashboardLoadingState } from './DashboardDataState';

interface Message {
  id: string;
  from_admin: boolean;
  subject: string;
  body: string;
  read: boolean;
  user_read: boolean;
  created_at: string;
}

export default function MessagesTab() {
  const { user } = useAuth();
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [composing, setComposing] = useState(false);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const loadMessages = useCallback(async () => {
    if (!user) return;
    setLoadError(null);
    const { data, error } = await supabase
      .from('messages')
      .select('id, from_admin, subject, body, read, user_read, created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: true })
      .limit(100);
    if (error) {
      setLoadError(error.message);
      setLoading(false);
      return;
    }
    setMessages((data as Message[]) ?? []);
    setLoading(false);

    // Mark admin messages as read by the user
    const unreadIds = (data as Message[] | null)?.filter(m => m.from_admin && !m.user_read).map(m => m.id) ?? [];
    if (unreadIds.length > 0) {
      await supabase.from('messages').update({ user_read: true }).in('id', unreadIds);
    }
  }, [user]);

  useEffect(() => {
    loadMessages();
  }, [loadMessages]);

  // Realtime: refresh when new messages arrive (e.g. admin replies)
  useEffect(() => {
    if (!user) return;
    const channel = supabase
      .channel('user-messages-changes')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload) => {
        if (payload.new && (payload.new as { user_id?: string }).user_id === user.id) {
          loadMessages();
        }
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user, loadMessages]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !subject.trim() || !body.trim()) return;
    setSending(true);
    setSendError(null);
    const { error } = await supabase.from('messages').insert({
      user_id: user.id,
      from_admin: false,
      subject: subject.trim(),
      body: body.trim(),
      user_read: true,
      admin_read: false,
      read: true,
    });
    setSending(false);
    if (error) {
      setSendError('Failed to send message. Please try again.');
      return;
    }
    setSubject('');
    setBody('');
    setComposing(false);
    loadMessages();
  };

  const unreadCount = messages.filter((m) => !m.user_read && m.from_admin).length;

  if (loading) return <DashboardLoadingState />;
  if (loadError) return <DashboardErrorState message={loadError} onRetry={() => { setLoading(true); void loadMessages(); }} />;

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-ink mb-1">Messages</h1>
          <p className="text-sm text-ink-soft/50">
            {unreadCount > 0 ? `${unreadCount} unread message${unreadCount > 1 ? 's' : ''} from support.` : 'Your inbox is up to date.'}
          </p>
        </div>
        <button
          onClick={() => setComposing(!composing)}
          className="inline-flex items-center gap-2 bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-bold text-xs px-4 py-2 rounded-lg hover:shadow-lg hover:shadow-gold-500/25 transition-all"
        >
          <Send className="w-4 h-4" />
          New Message
        </button>
      </div>

      {/* Compose form */}
      {composing && (
        <form onSubmit={handleSend} className="bg-surface-2 rounded-xl border border-border p-5 space-y-4">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-bold text-ink">New Message to Support</h3>
            <button type="button" onClick={() => setComposing(false)} className="text-ink-soft/40 hover:text-ink">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div>
            <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">Subject</label>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Message subject"
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-border bg-surface text-ink placeholder-ink-soft/30 outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-ink-soft/60 mb-1.5 block uppercase tracking-wider">Message</label>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Type your message to support..."
              rows={4}
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-border bg-surface text-ink placeholder-ink-soft/30 outline-none focus:border-gold-500/50 focus:ring-2 focus:ring-gold-500/10 transition-all resize-none"
            />
          </div>
          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={sending || !subject.trim() || !body.trim()}
              className="inline-flex items-center gap-2 bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950 font-bold text-xs px-4 py-2 rounded-lg hover:shadow-lg hover:shadow-gold-500/25 transition-all disabled:opacity-60"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              Send Message
            </button>
            <button type="button" onClick={() => setComposing(false)} className="text-xs font-medium text-ink-soft/60 hover:text-ink px-3 py-2">
              Cancel
            </button>
          </div>
          {sendError && <p className="text-xs text-bear">{sendError}</p>}
        </form>
      )}

      {/* Conversation thread */}
      {messages.length === 0 && !composing ? (
        <div className="bg-surface-2 rounded-xl border border-border p-12 text-center">
          <Mail className="w-10 h-10 text-ink-soft/20 mx-auto mb-3" />
          <p className="text-sm text-ink-soft/50">No messages yet. Contact support by sending a new message.</p>
        </div>
      ) : messages.length > 0 ? (
        <div className="bg-surface-2 rounded-xl border border-border overflow-hidden flex flex-col" style={{ maxHeight: 'calc(100vh - 280px)' }}>
          {/* Thread header */}
          <div className="flex items-center gap-3 px-5 py-4 border-b border-border">
            <div className="w-9 h-9 rounded-full bg-gold-500/15 flex items-center justify-center">
              <MessageSquare className="w-4 h-4 text-gold-300" />
            </div>
            <div>
              <div className="text-sm font-bold text-ink">Support Conversation</div>
              <div className="text-xs text-ink-soft/50">
                {unreadCount > 0 ? `${unreadCount} unread` : 'All messages read'}
              </div>
            </div>
          </div>

          {/* Messages scroll area */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3">
            {messages.map((m) => (
              <div key={m.id} className={`flex ${m.from_admin ? 'justify-start' : 'justify-end'}`}>
                <div
                  className={`max-w-[80%] rounded-xl px-4 py-2.5 ${
                    m.from_admin
                      ? 'bg-surface-3 text-ink border border-border'
                      : 'bg-gradient-to-r from-gold-300 to-gold-500 text-navy-950'
                  }`}
                >
                  <div className="text-xs font-bold mb-1 opacity-70">
                    {m.from_admin ? 'Support' : 'You'}
                  </div>
                  <div className="text-sm leading-relaxed">{m.body}</div>
                  <div className={`text-[10px] mt-1 ${m.from_admin ? 'text-ink-soft/40' : 'text-navy-950/50'}`}>
                    {new Date(m.created_at).toLocaleString()}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Quick reply hint */}
          <div className="px-4 py-3 border-t border-border">
            <button
              onClick={() => setComposing(true)}
              className="flex items-center gap-2 w-full px-3.5 py-2.5 text-sm rounded-lg border border-border bg-surface text-ink-soft/50 hover:text-ink hover:border-gold-500/30 transition-all text-left"
            >
              <Send className="w-4 h-4 text-gold-300" />
              Write a new message to support...
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
