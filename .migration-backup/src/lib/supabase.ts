import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const FALLBACK_URL = import.meta.env.VITE_SUPABASE_URL || '';
const FALLBACK_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

let client: SupabaseClient;
let resolvedUrl = FALLBACK_URL;
let resolvedKey = FALLBACK_KEY;
let initPromise: Promise<SupabaseClient> | null = null;
let initDone = false;

// Callbacks fired after the client is swapped, so callers can re-attach listeners.
type SwapCallback = (c: SupabaseClient) => void;
const swapCallbacks: Set<SwapCallback> = new Set();

function buildClient(url: string, key: string): SupabaseClient {
  return createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
}

client = buildClient(FALLBACK_URL, FALLBACK_KEY);

export function getSupabaseUrl(): string {
  return resolvedUrl || FALLBACK_URL;
}

export function getSupabaseAnonKey(): string {
  return resolvedKey || FALLBACK_KEY;
}

export function isSupabaseReady(): boolean {
  return initDone;
}

/** Register a callback that fires once after the client is swapped to the valid-key client. */
export function onClientReady(cb: SwapCallback): () => void {
  if (initDone) {
    cb(client);
    return () => {};
  }
  swapCallbacks.add(cb);
  return () => swapCallbacks.delete(cb);
}

export async function initSupabase(): Promise<SupabaseClient> {
  if (initDone) return client;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const edgeUrl = `${FALLBACK_URL}/functions/v1/auth-proxy`;
    let newUrl = FALLBACK_URL;
    let newKey = FALLBACK_KEY;

    try {
      let res = await fetch(edgeUrl, { method: 'GET', cache: 'no-store' });
      if (!res.ok && FALLBACK_KEY) {
        res = await fetch(edgeUrl, {
          method: 'GET',
          cache: 'no-store',
          headers: { apikey: FALLBACK_KEY },
        });
      }
      if (!res.ok) throw new Error(`Auth service unavailable (${res.status})`);
      const data: unknown = await res.json();
      if (
        typeof data === 'object' &&
        data !== null &&
        typeof (data as { supabaseUrl?: unknown }).supabaseUrl === 'string' &&
        typeof (data as { anonKey?: unknown }).anonKey === 'string'
      ) {
        newUrl = (data as { supabaseUrl: string }).supabaseUrl;
        newKey = (data as { anonKey: string }).anonKey;
      }
    } catch {
      // Keep the local key as a fallback for environments where it is valid.
    }

    if (!newUrl || !newKey) {
      throw new Error('Missing Supabase environment variables.');
    }

    const keyChanged = newKey !== FALLBACK_KEY || newUrl !== FALLBACK_URL;

    if (keyChanged) {
      const oldClient = client;
      const newClient = buildClient(newUrl, newKey);

      // Transfer any existing session from the old client
      const { data: sessionData } = await oldClient.auth.getSession();
      if (sessionData.session) {
        await newClient.auth.setSession({
          access_token: sessionData.session.access_token,
          refresh_token: sessionData.session.refresh_token,
        });
      }

      resolvedUrl = newUrl;
      resolvedKey = newKey;
      client = newClient;
    }

    initDone = true;

    // Notify all waiting listeners that the final client is ready
    for (const cb of swapCallbacks) {
      try { cb(client); } catch { /* ignore listener errors */ }
    }
    swapCallbacks.clear();

    return client;
  })();

  return initPromise;
}

export const supabase = new Proxy({} as SupabaseClient, {
  get(_target, prop) {
    const value = (client as unknown as Record<string | symbol, unknown>)[prop];
    return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(client) : value;
  },
});
