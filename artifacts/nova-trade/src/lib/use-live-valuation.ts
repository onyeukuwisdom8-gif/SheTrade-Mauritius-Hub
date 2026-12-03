import { useEffect, useState } from 'react';
import { useAuth, type LiveValuation } from './auth-context';

export function useLiveValuation(initial: LiveValuation | null = null) {
  const { user, loadValuation } = useAuth();
  const [valuation, setValuation] = useState<LiveValuation | null>(initial);

  useEffect(() => {
    if (!user.id) {
      setValuation(initial);
      return;
    }
    let active = true;
    const refresh = async () => {
      const result = await loadValuation();
      if (active && result.data) setValuation(result.data);
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 1500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [user, loadValuation, initial]);

  return valuation;
}