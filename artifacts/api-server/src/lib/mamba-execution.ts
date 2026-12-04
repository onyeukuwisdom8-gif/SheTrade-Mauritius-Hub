/**
 * MAMBA ROBOT — execution provider abstraction.
 *
 * HONESTY RULE (non-negotiable): no live execution provider is configured
 * for Mamba Robot. The default provider is the no-op provider below, which
 * REFUSES to execute trades and reports every placed trade as
 * "awaiting_live_execution_configuration". A placed trade is recorded as a
 * trade intent/request only — it is never given a fabricated win/loss result,
 * opening/closing price, or profit.
 *
 * To connect a real execution service later:
 *   1. Implement MambaExecutionProvider (getQuote / placeTrade / getTradeStatus)
 *      in a new file, e.g. src/lib/mamba-execution-<broker>.ts.
 *   2. Call registerMambaExecutionProvider(new MyBrokerProvider()) at server
 *      startup (or set MAMBA_EXECUTION_PROVIDER to a registered name) and
 *      set the `execution_provider` key in mamba_config to the provider name.
 *   3. Verify end-to-end with a real (small) trade before telling users that
 *      live trading is operational. Until then the UI must keep showing
 *      "Awaiting live execution configuration".
 *
 * Market prices always come from the platform's existing real market data
 * (market-stream.ts). If a live price is unavailable for an asset, the API
 * returns price: null instead of inventing one.
 */

export type MambaDirection = "long" | "short";

export interface MambaTradeIntent {
  reference: string;
  userId: string;
  symbol: string;
  direction: MambaDirection;
  durationMinutes: number;
  /** Real market quote at request time, or null when no live price exists. */
  requestedPrice: number | null;
}

export interface MambaExecutionQuote {
  symbol: string;
  price: number | null;
  source: string;
  asOf: string;
}

export type MambaExecutionOutcome =
  | "awaiting_configuration"
  | "accepted"
  | "executed"
  | "failed";

export interface MambaExecutionResult {
  outcome: MambaExecutionOutcome;
  providerRef?: string | null;
  message: string;
}

export interface MambaExecutionProvider {
  readonly name: string;
  /** False until a real, authorized execution service is connected + tested. */
  readonly configured: boolean;
  getQuote(symbol: string): Promise<MambaExecutionQuote>;
  placeTrade(intent: MambaTradeIntent): Promise<MambaExecutionResult>;
  getTradeStatus(reference: string): Promise<{ status: string; message: string }>;
}

/** The default provider. It never executes anything. */
export class NoopMambaExecutionProvider implements MambaExecutionProvider {
  readonly name = "none";
  readonly configured = false;

  async getQuote(symbol: string): Promise<MambaExecutionQuote> {
    return { symbol, price: null, source: "none", asOf: new Date().toISOString() };
  }

  async placeTrade(intent: MambaTradeIntent): Promise<MambaExecutionResult> {
    return {
      outcome: "awaiting_configuration",
      providerRef: null,
      message:
        "Live trade execution is not configured yet. Your trade request has been recorded as " +
        `reference ${intent.reference} and will remain pending until a live execution provider is connected. ` +
        "No market position was opened and no result has been calculated.",
    };
  }

  async getTradeStatus(reference: string): Promise<{ status: string; message: string }> {
    return {
      status: "awaiting_live_execution_configuration",
      message:
        `Trade ${reference} is recorded and awaiting a live execution provider. ` +
        "No position has been opened.",
    };
  }
}

const providers = new Map<string, MambaExecutionProvider>();
providers.set("none", new NoopMambaExecutionProvider());

export function registerMambaExecutionProvider(provider: MambaExecutionProvider): void {
  providers.set(provider.name, provider);
}

/** Returns the configured provider, or the no-op provider when none is set. */
export function getMambaExecutionProvider(): MambaExecutionProvider {
  const configuredName = (process.env.MAMBA_EXECUTION_PROVIDER ?? "none").trim().toLowerCase();
  return providers.get(configuredName) ?? providers.get("none")!;
}

/** True only when a real execution provider is registered AND configured. */
export function isMambaExecutionConfigured(): boolean {
  return getMambaExecutionProvider().configured;
}
