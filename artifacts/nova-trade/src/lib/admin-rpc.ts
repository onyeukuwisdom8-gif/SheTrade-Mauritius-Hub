import { useCallback } from 'react';
import { supabase } from '@/lib/supabase';

export interface AdminRpcError { code?: string; message?: string }
export interface AdminRpcResult<T = unknown> { data: T | null; error: AdminRpcError | null }
export type AdminRpc = <T = unknown>(name: string, args?: Record<string, unknown>) => Promise<AdminRpcResult<T>>;
export type AdminRequest = <T = unknown>(request: () => PromiseLike<AdminRpcResult<T>>) => Promise<AdminRpcResult<T>>;
export type AdminPreflight = () => Promise<AdminRpcResult<{ ok: true; role: string }>>;

export function useAdminRpc(): { rpcWithRetry: AdminRpc; requestWithRetry: AdminRequest; adminPreflight: AdminPreflight } {
  const rpcWithRetry: AdminRpc = useCallback(async <T = unknown>(name: string, args?: Record<string, unknown>) => {
    return supabase.rpc(name, args) as Promise<AdminRpcResult<T>>;
  }, []);
  const requestWithRetry: AdminRequest = useCallback(async <T = unknown>(request: () => PromiseLike<AdminRpcResult<T>>) => request(), []);
  const adminPreflight: AdminPreflight = useCallback(async () => {
    try {
      const response = await fetch('/api/nova/admin-preflight', {
        credentials: 'include',
        cache: 'no-store',
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        return {
          data: null,
          error: {
            code: typeof body?.code === 'string' ? body.code : undefined,
            message: typeof body?.error === 'string' ? body.error : `Company preflight failed (${response.status})`,
          },
        };
      }
      return { data: (body?.data ?? body) as { ok: true; role: string }, error: null };
    } catch (error) {
      return {
        data: null,
        error: { message: error instanceof Error ? error.message : String(error) },
      };
    }
  }, []);
  return { rpcWithRetry, requestWithRetry, adminPreflight };
}