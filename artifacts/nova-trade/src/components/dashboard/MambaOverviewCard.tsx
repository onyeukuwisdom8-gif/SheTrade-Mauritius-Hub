import { useEffect, useState } from "react";
import { Bot, ArrowRight, Clock3, Zap } from "lucide-react";
import { mambaApi } from "@/lib/mamba-api";
import type { MambaStatus, MambaMarketFlow } from "@/lib/mamba-api";
import { formatMoney } from "@/lib/money";
import type { DashboardTab } from "@/components/dashboard/DashboardShell";

/**
 * Prominent MAMBA ROBOT section on every user's dashboard home.
 * Fails silently (renders nothing) if the Mamba API is unreachable, so the
 * overview can never break because of this card.
 */
export default function MambaOverviewCard({ onNavigate }: { onNavigate: (tab: DashboardTab) => void }) {
  const [status, setStatus] = useState<MambaStatus | null>(null);
  const [flow, setFlow] = useState<MambaMarketFlow | null>(null);

  useEffect(() => {
    let cancelled = false;
    mambaApi
      .getStatus()
      .then((s) => {
        if (!cancelled) setStatus(s);
      })
      .catch(() => {
        /* Silent: the card simply does not render. */
      });
    // v2 market flow fails soft — the card still renders from status alone.
    mambaApi
      .getMarketFlow()
      .then((f) => {
        if (!cancelled) setFlow(f);
      })
      .catch(() => {
        /* Silent. */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!status) return null;

  const subscription = status.subscription;
  const allowance = status.allowance;
  const hasActiveSub = subscription?.status === "active";
  const runsGated = Boolean(hasActiveSub && flow?.has_subscription && !flow.runs_active);
  const openTrades = (flow?.trades ?? []).filter((t) => t.status === "EXECUTING").length;
  const daysLeft = subscription
    ? Math.max(0, Math.ceil((new Date(subscription.expires_at).getTime() - Date.now()) / (24 * 60 * 60 * 1000)))
    : null;

  return (
    <div
      className="relative overflow-hidden rounded-2xl border p-5 sm:p-6"
      style={{
        borderColor: "rgba(22,199,132,0.35)",
        background: "linear-gradient(135deg, #05070D 0%, #0B1F16 55%, #0B0F1A 100%)",
        color: "#F1F5F9",
      }}
    >
      <div
        className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full blur-3xl"
        style={{ background: "rgba(22,199,132,0.25)" }}
      />
      <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl" style={{ background: "linear-gradient(135deg, #16C784, #0B5E3F)", boxShadow: "0 0 24px rgba(22,199,132,0.45)" }}>
          <Bot className="h-6 w-6 text-white" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-lg font-black tracking-tight sm:text-xl">MAMBA ROBOT</p>
          <p className="text-sm" style={{ color: "#8B98AD" }}>Activate. Trade. Relax. Let Mamba Handle the Market.</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold">
            <span style={{ color: "#D4A843" }}>Mamba balance: {formatMoney(status.mamba_balance ?? 0)}</span>
            {hasActiveSub ? (
              <>
                <span className="inline-flex items-center gap-1" style={{ color: "#16C784" }}>
                  <Zap className="h-3.5 w-3.5" /> {subscription!.package_name} active
                </span>
                {runsGated ? (
                  <span style={{ color: "#D4A843" }}>
                    Your live dashboard goes live once the company approves the trade runs.
                  </span>
                ) : flow?.runs_active ? (
                  <>
                    <span style={{ color: "#8B98AD" }}>
                      {flow.trades_opened_today} trades opened today · {openTrades} open now
                    </span>
                    {allowance && (
                      <span style={{ color: "#8B98AD" }}>
                        {allowance.remaining} / {allowance.limit} trades left today
                      </span>
                    )}
                  </>
                ) : (
                  allowance && (
                    <span style={{ color: "#8B98AD" }}>
                      {allowance.remaining} / {allowance.limit} trades left today
                    </span>
                  )
                )}
                {daysLeft !== null && (
                  <span className="inline-flex items-center gap-1" style={{ color: "#8B98AD" }}>
                    <Clock3 className="h-3.5 w-3.5" /> {daysLeft} days left
                  </span>
                )}
              </>
            ) : (
              <span style={{ color: "#D4A843" }}>50 premium packages from {formatMoney(700)}/month — up to 100 trades a day.</span>
            )}
          </div>
        </div>
        <button
          onClick={() => onNavigate("mamba")}
          className="inline-flex shrink-0 items-center gap-2 rounded-xl px-5 py-3 text-sm font-black"
          style={{ background: "linear-gradient(135deg, #16C784, #0B8A5C)", color: "#04120B", boxShadow: "0 0 24px rgba(22,199,132,0.35)" }}
        >
          {hasActiveSub ? "Open Mamba Robot" : "Explore Mamba Robot"}
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
