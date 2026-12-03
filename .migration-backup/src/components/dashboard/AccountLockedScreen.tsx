import { useState, useEffect } from 'react';
import { Lock, MessageCircle, Send, LogOut, AlertTriangle } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import SheTradeLogoSVG from '@/components/SheTradeLogoSVG';
import type { ToastType } from '@/components/Toast';

interface Props {
  onExit: () => void;
  notify: (type: ToastType, message: string) => void;
}

interface SupportContacts {
  whatsapp_number: string;
  whatsapp_display_name: string;
  telegram_username: string;
  telegram_display_name: string;
}

export default function AccountLockedScreen({ onExit, notify }: Props) {
  const { profile, signOut } = useAuth();
  const [contacts, setContacts] = useState<SupportContacts | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadContacts = async () => {
      const { data, error } = await supabase
        .from('admin_settings')
        .select('key, value');
      if (error) {
        setLoading(false);
        return;
      }
      const get = (key: string) => {
        const row = (data ?? []).find((r: { key: string; value: string }) => r.key === key);
        return row?.value ?? '';
      };
      setContacts({
        whatsapp_number: get('whatsapp_number'),
        whatsapp_display_name: get('whatsapp_display_name'),
        telegram_username: get('telegram_username'),
        telegram_display_name: get('telegram_display_name'),
      });
      setLoading(false);
    };
    loadContacts();
  }, []);

  const handleSignOut = async () => {
    await signOut();
    onExit();
  };

  const whatsappUrl = contacts?.whatsapp_number
    ? `https://wa.me/${contacts.whatsapp_number.replace(/[^0-9]/g, '')}`
    : null;
  const telegramUrl = contacts?.telegram_username
    ? `https://t.me/${contacts.telegram_username.replace(/^@/, '')}`
    : null;

  const lockMessage = profile?.account_lock_message?.trim()
    ? profile.account_lock_message
    : 'Your account has been suspended. Please contact our support team for assistance.';

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-surface">
      <div className="w-full max-w-md">
        <div className="flex flex-col items-center mb-8">
          <SheTradeLogoSVG height={48} variant="full" />
        </div>

        <div className="bg-surface-2 rounded-2xl border border-border shadow-xl overflow-hidden">
          {/* Header */}
          <div className="px-6 py-8 text-center border-b border-border bg-bear/5">
            <div className="w-16 h-16 rounded-full bg-bear/10 flex items-center justify-center mx-auto mb-4">
              <Lock className="w-8 h-8 text-bear" />
            </div>
            <h1 className="text-xl font-bold text-ink mb-2">Account Suspended</h1>
            <p className="text-sm text-ink-soft/60">
              {profile?.first_name ? `Hi ${profile.first_name},` : 'Hello,'} your account access has been temporarily restricted.
            </p>
          </div>

          {/* Lock message from admin */}
          <div className="px-6 py-5">
            <div className="flex items-start gap-3 p-4 rounded-lg bg-surface-3 border border-border">
              <AlertTriangle className="w-5 h-5 text-gold-400 shrink-0 mt-0.5" />
              <p className="text-sm text-ink-soft/80 leading-relaxed">{lockMessage}</p>
            </div>
          </div>

          {/* Contact options */}
          <div className="px-6 pb-6 space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-ink-soft/50 mb-3">Contact Support</h2>

            {loading ? (
              <div className="flex justify-center py-4">
                <div className="animate-spin w-6 h-6 border-2 border-gold-300 border-t-transparent rounded-full" />
              </div>
            ) : (
              <>
                {whatsappUrl && (
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => notify('info', 'Opening WhatsApp in a new tab...')}
                    className="flex items-center gap-3 w-full px-4 py-3 rounded-xl bg-[#25D366]/10 border border-[#25D366]/30 hover:bg-[#25D366]/20 transition-colors group"
                  >
                    <div className="w-10 h-10 rounded-full bg-[#25D366]/20 flex items-center justify-center shrink-0">
                      <MessageCircle className="w-5 h-5 text-[#25D366]" />
                    </div>
                    <div className="text-left min-w-0">
                      <div className="text-sm font-semibold text-ink">WhatsApp</div>
                      <div className="text-xs text-ink-soft/50 truncate">
                        {contacts?.whatsapp_display_name || contacts?.whatsapp_number}
                      </div>
                    </div>
                  </a>
                )}

                {telegramUrl && (
                  <a
                    href={telegramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => notify('info', 'Opening Telegram in a new tab...')}
                    className="flex items-center gap-3 w-full px-4 py-3 rounded-xl bg-[#0088cc]/10 border border-[#0088cc]/30 hover:bg-[#0088cc]/20 transition-colors group"
                  >
                    <div className="w-10 h-10 rounded-full bg-[#0088cc]/20 flex items-center justify-center shrink-0">
                      <Send className="w-5 h-5 text-[#0088cc]" />
                    </div>
                    <div className="text-left min-w-0">
                      <div className="text-sm font-semibold text-ink">Telegram</div>
                      <div className="text-xs text-ink-soft/50 truncate">
                        {contacts?.telegram_display_name || contacts?.telegram_username}
                      </div>
                    </div>
                  </a>
                )}

                {!whatsappUrl && !telegramUrl && (
                  <p className="text-sm text-ink-soft/50 text-center py-4">
                    Please try again later or email support.
                  </p>
                )}
              </>
            )}
          </div>

          {/* Sign out */}
          <div className="px-6 py-4 border-t border-border">
            <button
              onClick={handleSignOut}
              className="flex items-center justify-center gap-2 w-full px-4 py-2.5 rounded-lg text-sm font-medium text-ink-soft/60 hover:text-ink hover:bg-surface-3 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              Sign Out
            </button>
          </div>
        </div>

        <p className="text-center text-xs text-ink-soft/30 mt-6">
          SheTrade PremiumHub &middot; Your security is our priority
        </p>
      </div>
    </div>
  );
}
