/**
 * Nova API compatibility client.
 *
 * The dashboard historically used Supabase's fluent PostgREST client. Keeping
 * this small adapter lets those components use the same query shapes while all
 * requests are handled by the same-origin, Clerk-cookie authenticated API.
 */
type Row = Record<string, any>;
type NovaError = Error & { code?: string };
type QueryResult<T = any> = { data: T; error: NovaError | null; count?: number | null };

const api = '/api/nova';

async function request<T = any>(url: string, init: RequestInit = {}): Promise<QueryResult<T>> {
  try {
    const response = await fetch(url, {
      ...init,
      credentials: 'include',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', ...(init.headers || {}) },
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      const message = body && typeof body.error === 'string' ? body.error : `Request failed (${response.status})`;
      const error = new Error(message) as NovaError;
      // Nova returns a machine-readable code for authorization failures.
      // Preserve it on the compatibility error so the admin client can
      // distinguish a pre-mutation MFA denial from other RPC failures.
      if (body && typeof body.code === 'string') error.code = body.code;
      return { data: null as T, error };
    }
    return { data: (body?.data ?? body) as T, error: null, count: body?.count };
  } catch (error) {
    return { data: null as T, error: (error instanceof Error ? error : new Error(String(error))) as NovaError };
  }
}

class NovaQuery<T extends Row = Row> implements PromiseLike<QueryResult<any>> {
  private method = 'GET';
  private body: unknown;
  private filters: Array<[string, string, unknown]> = [];
  private ordering: { column: string; ascending: boolean } | null = null;
  private maxRows: number | null = null;
  private one = false;
  private maybe = false;
  private columns = '*';
  private selected = false;

  constructor(private readonly table: string) {}

  select(columns = '*', options?: { count?: string; head?: boolean }) {
    this.columns = columns;
    this.selected = true;
    // Supabase permits `select()` after insert/update. It must not change the
    // mutation verb; HEAD is meaningful only for an initial GET count query.
    if (options?.head && this.method === 'GET') this.method = 'HEAD';
    return this;
  }
  insert(values: unknown) { this.method = 'POST'; this.body = values; return this; }
  update(values: unknown) { this.method = 'PATCH'; this.body = values; return this; }
  delete() { this.method = 'DELETE'; return this; }
  upsert(values: unknown) { this.method = 'POST'; this.body = values; return this; }
  eq(column: string, value: unknown) { this.filters.push(['eq', column, value]); return this; }
  neq(column: string, value: unknown) { this.filters.push(['neq', column, value]); return this; }
  in(column: string, value: unknown[]) { this.filters.push(['in', column, value]); return this; }
  order(column: string, options?: { ascending?: boolean }) {
    this.ordering = { column, ascending: options?.ascending !== false }; return this;
  }
  limit(value: number) { this.maxRows = value; return this; }
  single() { this.one = true; return this; }
  maybeSingle() { this.maybe = true; return this; }

  private execute(): Promise<QueryResult<any>> {
    const params = new URLSearchParams();
    params.set('select', this.columns);
    this.filters.forEach(([operator, column, value]) =>
      params.set(column, `${operator}.${Array.isArray(value) ? value.join(',') : String(value)}`));
    if (this.ordering) params.set('order', `${this.ordering.column}.${this.ordering.ascending ? 'asc' : 'desc'}`);
    if (this.maxRows !== null) params.set('limit', String(this.maxRows));
    if (this.one) params.set('single', 'true');
    if (this.maybe) params.set('maybeSingle', 'true');
    const query = params.toString();
    const url = `${api}/table/${encodeURIComponent(this.table)}${query ? `?${query}` : ''}`;
    return request<T | T[] | null>(url, {
      method: this.method,
      ...(this.body === undefined ? {} : { body: JSON.stringify(this.body) }),
    }).then(result => {
      if (result.error) return result;
      const raw = result.data;
      const rows = Array.isArray(raw) ? raw : raw == null ? [] : [raw];
      if (this.one && rows.length !== 1) return { data: null, error: new Error(rows.length ? 'Multiple rows returned' : 'No rows returned') as NovaError };
      if (this.one || this.maybe) return { ...result, data: (rows[0] ?? null) as T | null };
      return { ...result, data: Array.isArray(raw) ? raw : raw == null ? [] : raw };
    });
  }

  then<TResult1 = QueryResult<any>, TResult2 = never>(
    onfulfilled?: ((value: QueryResult<any>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ) { return this.execute().then(onfulfilled, onrejected); }
}

type ChannelHandler = (payload: { event: string; table: string; new: any; old: any }) => void;
class PollingChannel {
  private handlers: Array<{ table?: string; callback: ChannelHandler }> = [];
  private timers: ReturnType<typeof setInterval>[] = [];
  private snapshots = new Map<string, string>();
  on(_event?: string, filter?: { table?: string; [key: string]: any }, callback?: ChannelHandler) {
    if (callback) this.handlers.push({ table: filter?.table, callback });
    return this;
  }
  subscribe(callback?: (status: string) => void) {
    callback?.('SUBSCRIBED');
    for (const handler of this.handlers) {
      if (!handler.table) continue;
      const poll = async () => {
        const result = await request<any>(`${api}/table/${encodeURIComponent(handler.table!)}`);
        if (result.error) return;
        const snapshot = JSON.stringify(result.data);
        const previous = this.snapshots.get(handler.table!);
        this.snapshots.set(handler.table!, snapshot);
        if (previous !== undefined && previous !== snapshot) {
          handler.callback({ event: '*', table: handler.table!, new: result.data, old: undefined });
        }
      };
      void poll();
      this.timers.push(setInterval(poll, 10000));
    }
    return this;
  }
  unsubscribe() { this.timers.forEach(clearInterval); this.timers = []; return this; }
}

export const supabase = {
  from: <T extends Row = Row>(table: string) => new NovaQuery<T>(table),
  rpc: <T = any>(name: string, args?: Record<string, unknown>) =>
    request<T>(`${api}/rpc/${encodeURIComponent(name)}`, { method: 'POST', body: JSON.stringify(args || {}) }),
  channel: (_name?: string) => new PollingChannel(),
  removeChannel: (channel?: { unsubscribe?: () => unknown }) => { channel?.unsubscribe?.(); },
  auth: {
    getSession: async () => ({ data: { session: null }, error: null }),
    signOut: async () => undefined,
  },
};

export const initSupabase = async () => supabase;
export const isSupabaseReady = () => true;
export const isSupabaseConfigured = true;
export const onClientReady = (_callback: (client: typeof supabase) => () => void) => () => undefined;