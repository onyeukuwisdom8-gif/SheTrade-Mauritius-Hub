import { useEffect, useState } from 'react';
import { Download, Share, SquarePlus, X } from 'lucide-react';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
};

const DISMISS_KEY = 'shetrade-install-dismissed-at';
const DISMISS_FOR_MS = 7 * 24 * 60 * 60 * 1000;

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches
    || (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function isIosSafari() {
  const ua = window.navigator.userAgent;
  const ios = /iPad|iPhone|iPod/.test(ua)
    || (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
  const safari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  return ios && safari;
}

function wasRecentlyDismissed() {
  try {
    const dismissedAt = Number(window.localStorage.getItem(DISMISS_KEY));
    return Number.isFinite(dismissedAt) && Date.now() - dismissedAt < DISMISS_FOR_MS;
  } catch {
    return false;
  }
}

export default function InstallAppPrompt() {
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosHelp, setShowIosHelp] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (isStandalone() || wasRecentlyDismissed()) return;

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as BeforeInstallPromptEvent);
      setShowIosHelp(false);
      setVisible(true);
    };
    const onAppInstalled = () => {
      setInstallEvent(null);
      setVisible(false);
      try { window.localStorage.removeItem(DISMISS_KEY); } catch { /* storage unavailable */ }
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);

    if (isIosSafari()) {
      setShowIosHelp(true);
      setVisible(true);
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  if (!visible || (!installEvent && !showIosHelp)) return null;

  const dismiss = () => {
    setVisible(false);
    try { window.localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* storage unavailable */ }
  };

  const install = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    const choice = await installEvent.userChoice;
    setInstallEvent(null);
    setVisible(false);
    if (choice.outcome === 'dismissed') {
      try { window.localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* storage unavailable */ }
    }
  };

  return (
    <aside
      aria-label="Install SheTrade app"
      className="fixed inset-x-3 bottom-3 z-[90] mx-auto max-w-md rounded-2xl border border-white/15 bg-[#0d1424]/95 p-4 text-white shadow-2xl backdrop-blur sm:inset-x-auto sm:right-5 sm:bottom-5 sm:mx-0 sm:w-[380px]"
      style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="flex items-start gap-3">
        <img src="/icon-192.png" alt="" className="h-12 w-12 shrink-0 rounded-xl" />
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-black">Install SheTrade</h2>
          {showIosHelp ? (
            <p className="mt-1 text-sm leading-5 text-white/70">
              Tap <Share aria-hidden="true" className="mx-0.5 inline h-4 w-4 align-text-bottom" /> Share,
              then <SquarePlus aria-hidden="true" className="mx-0.5 inline h-4 w-4 align-text-bottom" /> Add to Home Screen.
              Dashboard and Company Panel shortcuts are included.
            </p>
          ) : (
            <p className="mt-1 text-sm leading-5 text-white/70">
              Add the app to your home screen. Dashboard and Company Panel shortcuts are included.
            </p>
          )}
          {installEvent && (
            <button
              type="button"
              onClick={() => void install()}
              className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-red-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <Download aria-hidden="true" className="h-4 w-4" />
              Install app
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss install app message"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white/70 hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <X aria-hidden="true" className="h-5 w-5" />
        </button>
      </div>
    </aside>
  );
}
