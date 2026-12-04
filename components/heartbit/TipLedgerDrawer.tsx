"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { ListOrdered } from "lucide-react";
import { shortenAddress } from "@/lib/utils/utils";
import {
  useStreamTipEvents,
  type StreamTipEvent,
} from "@/lib/hooks/live/useStreamTipEvents";

// A busy stream uses at most six automatic requests per minute. The API’s
// 20-request allowance also covers opening the ledger and wallet-history reads.
const LIVE_SUMMARY_REFRESH_MS = 10_000;

type TipRow = {
  id: string;
  wallet: string;
  sticker_token_id: number | null;
  sticker_ipfs_hash: string | null;
  seconds: number;
  usdc_amount: number;
  tx_hash: string | null;
  created_at: string;
};

type TipLedgerDrawerProps = {
  videoId: string;
  /** When true, refresh the total and append incoming ledger entries via Realtime. */
  liveUpdates?: boolean;
  /** Bump after the local tipper records a tip, even if Realtime is not active. */
  refreshKey?: number;
};

function tipFromEvent(tip: StreamTipEvent): TipRow {
  return {
    id: tip.id,
    wallet: tip.wallet,
    sticker_token_id: tip.sticker_token_id,
    sticker_ipfs_hash: tip.sticker_ipfs_hash,
    seconds: tip.seconds,
    usdc_amount: tip.usdc_amount,
    tx_hash: tip.tx_hash,
    created_at: tip.created_at,
  };
}

/** Extract stream id from `stream:{id}` video keys used for live tips. */
function streamIdFromVideoId(videoId: string): string | null {
  if (!videoId.startsWith("stream:")) return null;
  return videoId.slice("stream:".length) || null;
}

function formatUsdc(value: string): string {
  const [integer, fraction = ""] = value.split(".");
  const decimals = fraction.replace(/0+$/, "").padEnd(2, "0");
  return `${integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${decimals}`;
}

export function TipLedgerDrawer(props: TipLedgerDrawerProps) {
  return <TipLedgerDrawerContent key={props.videoId} {...props} />;
}

function TipLedgerDrawerContent({
  videoId,
  liveUpdates = false,
  refreshKey = 0,
}: TipLedgerDrawerProps) {
  const [open, setOpen] = useState(false);
  const [tips, setTips] = useState<TipRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [ledgerError, setLedgerError] = useState(false);
  const [totalUsdc, setTotalUsdc] = useState<string | null>(null);
  const [totalError, setTotalError] = useState(false);
  const [summaryRevision, setSummaryRevision] = useState(0);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const res = await fetch(
          `/api/stickers/tips?videoId=${encodeURIComponent(videoId)}&summary=1`,
          { signal: controller.signal, cache: "no-store" },
        );
        if (!res.ok) throw new Error("Failed to load tip total");
        const { totalUsdc: total } = await res.json();
        if (typeof total !== "string" || !/^\d+(?:\.\d{1,6})?$/.test(total)) {
          throw new Error("Invalid tip total");
        }
        if (!controller.signal.aborted) {
          setTotalUsdc(total);
          setTotalError(false);
        }
      } catch {
        if (!controller.signal.aborted) setTotalError(true);
      }
    })();
    return () => controller.abort();
  }, [videoId, refreshKey, summaryRevision]);

  useEffect(() => () => {
    if (refreshTimer.current !== null) clearTimeout(refreshTimer.current);
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setLedgerError(false);
      try {
        const res = await fetch(
          `/api/stickers/tips?videoId=${encodeURIComponent(videoId)}`
        );
        if (!res.ok) {
          throw new Error(`Failed to load tip ledger (${res.status})`);
        }
        const json = await res.json();
        if (!cancelled) {
          setTips((current) => {
            const rows: TipRow[] = json.tips ?? [];
            const latest = new Map(rows.map((row) => [row.id, row]));
            for (const row of current) if (!latest.has(row.id)) latest.set(row.id, row);
            return [...latest.values()]
              .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
              .slice(0, 100);
          });
        }
      } catch {
        if (!cancelled) setLedgerError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, videoId, refreshKey]);

  const onLiveTip = useCallback((tip: StreamTipEvent) => {
    if (open) {
      setTips((prev) => (
        prev.some((row) => row.id === tip.id)
          ? prev
          : [tipFromEvent(tip), ...prev].slice(0, 100)
      ));
    }
    // Batch bursts and refetch the authoritative total rather than adding
    // events locally, which could double-count a row already in the snapshot.
    if (refreshTimer.current === null) {
      refreshTimer.current = setTimeout(() => {
        refreshTimer.current = null;
        setSummaryRevision((revision) => revision + 1);
      }, LIVE_SUMMARY_REFRESH_MS);
    }
  }, [open]);

  const streamId = streamIdFromVideoId(videoId);
  useStreamTipEvents(streamId, onLiveTip, liveUpdates && !!streamId);

  const totalLabel =
    totalUsdc !== null ? `${formatUsdc(totalUsdc)} USDC`
      : totalError ? "Unavailable" : "…";

  return (
    <Sheet open={open} onOpenChange={(nextOpen) => {
      setOpen(nextOpen);
      if (nextOpen) {
        setTips([]);
        setSummaryRevision((revision) => revision + 1);
      }
    }}>
      <div className="flex min-w-0 max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-0.5">
        <p className="max-w-full text-xs text-muted-foreground [overflow-wrap:anywhere]" aria-live={liveUpdates ? "off" : "polite"}>
          Recorded tips: <span className="font-medium tabular-nums text-foreground">{totalLabel}</span>
          {totalError && totalUsdc !== null && <span className="sr-only"> (last available total)</span>}
        </p>
        <SheetTrigger asChild>
          <Button type="button" variant="ghost" size="sm" className="gap-1.5">
            <ListOrdered className="h-4 w-4" />
            Tip ledger
          </Button>
        </SheetTrigger>
      </div>
      <SheetContent className="w-full sm:max-w-lg overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Tip ledger</SheetTitle>
          <SheetDescription className="text-left [overflow-wrap:anywhere]">
            Total recorded tips: <strong className="tabular-nums">{totalLabel}</strong>
            {totalError && totalUsdc !== null ? " (last available total)" : ""}
            <span className="block">Showing up to 100 recent tips.</span>
          </SheetDescription>
        </SheetHeader>
        <div className="mt-4 space-y-2">
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : ledgerError ? (
            <p className="text-sm text-muted-foreground">Couldn’t load the tip ledger. Try reopening it.</p>
          ) : tips.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No tips yet for this {streamId ? "stream" : "video"}.
            </p>
          ) : (
            <div className="rounded-md border">
              {/** Desktop / wide table — swipeable on small screens */}
              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full min-w-[520px] text-xs">
                  <thead className="bg-muted/50">
                    <tr className="text-muted-foreground">
                      <th className="px-3 py-2 text-left font-medium">When</th>
                      <th className="px-3 py-2 text-left font-medium">Fan</th>
                      <th className="px-3 py-2 text-left font-medium">Sticker</th>
                      <th className="px-3 py-2 text-right font-medium">USDC</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {tips.map((t) => (
                      <tr key={t.id}>
                        <td className="whitespace-nowrap px-3 py-2">
                          {new Date(t.created_at).toLocaleString()}
                        </td>
                        <td className="px-3 py-2 font-mono">
                          {shortenAddress(t.wallet)}
                        </td>
                        <td className="px-3 py-2">
                          {t.sticker_token_id != null ? `#${t.sticker_token_id}` : "—"}
                          <span className="block text-muted-foreground">
                            {t.seconds}s
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right font-medium">
                          ${Number(t.usdc_amount).toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/** Mobile card view — only visible on narrow screens */}
              <div className="sm:hidden">
                {tips.map((t) => (
                  <div
                    key={t.id}
                    className="border-b p-3 last:border-b-0"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-muted-foreground">
                        {shortenAddress(t.wallet)}
                      </span>
                      <span className="font-semibold text-pink-600">
                        ${Number(t.usdc_amount).toFixed(2)}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-muted-foreground">
                      {new Date(t.created_at).toLocaleString()}
                    </div>
                    <div className="mt-1 text-xs">
                      Sticker:{" "}
                      <span className="font-medium">
                        {t.sticker_token_id != null ? `#${t.sticker_token_id}` : "—"}
                      </span>
                      <span className="ml-3 text-muted-foreground">{t.seconds}s held</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
