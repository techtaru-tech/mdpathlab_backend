import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Download, ReceiptText } from "lucide-react";
import { ApiError, RECEIPT_MODE_LABEL, receiptsApi, type PaymentHistory, type PaymentReceipt } from "@/lib/api";
import { cn } from "@/lib/utils";

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

function ReceiptRow({ r, showBooking, onError }: { r: PaymentReceipt; showBooking: boolean; onError: (text: string) => void }) {
  const [busy, setBusy] = useState(false);
  async function download() {
    setBusy(true);
    try {
      await receiptsApi.download(r);
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Couldn't download the receipt — please try again");
    } finally {
      setBusy(false);
    }
  }
  return (
    <li className="flex items-center gap-3 py-3">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
        <ReceiptText className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold">
          ₹{r.amount.toLocaleString("en-IN")} <span className="font-semibold text-muted-foreground">· {RECEIPT_MODE_LABEL[r.mode]}</span>
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {r.receiptNumber} · {when(r.paidAt)}
          {showBooking ? (
            <>
              {" · "}
              <Link to="/booking/$orderId" params={{ orderId: r.orderId }} className="font-semibold text-primary hover:underline">
                {r.order.orderNumber}
              </Link>
            </>
          ) : null}
        </p>
      </div>
      <button
        type="button"
        onClick={download}
        disabled={busy}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-primary/20 px-3 py-1.5 text-xs font-bold text-primary hover:bg-primary-soft disabled:opacity-60"
      >
        <Download className="h-3.5 w-3.5" /> {busy ? "Preparing…" : "Receipt"}
      </button>
    </li>
  );
}

/** A booking's payment receipts (booking page): one per payment received. Nothing shows before the first payment. */
export function BookingReceipts({ orderId, refreshKey }: { orderId: string; refreshKey?: string }) {
  const [receipts, setReceipts] = useState<PaymentReceipt[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    receiptsApi.forOrder(orderId).then(setReceipts).catch(() => setReceipts([]));
  }, [orderId, refreshKey]);
  if (!receipts.length) return null;
  return (
    <div className="mt-4 border-t border-border pt-4">
      <p className="text-xs font-bold tracking-wide text-muted-foreground uppercase">{receipts.length === 1 ? "Payment receipt" : "Payment receipts"}</p>
      <ul className="divide-y divide-border">
        {receipts.map((r) => (
          <ReceiptRow key={r.id} r={r} showBooking={false} onError={setError} />
        ))}
      </ul>
      <p className="text-[11px] text-muted-foreground">PDF with every test, the price and how you paid</p>
      {error ? <p className="mt-2 text-xs font-semibold text-destructive">{error}</p> : null}
    </div>
  );
}

/** The patient's payment history (dashboard → Payments): every payment on every booking, newest first. */
export function PaymentHistoryList() {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PaymentHistory | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    receiptsApi
      .history(page)
      .then(setData)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Couldn't load your payments"));
  }, [page]);

  if (!data) return error ? <p className="text-sm font-semibold text-destructive">{error}</p> : <div className="h-32 animate-pulse rounded-2xl bg-muted" />;
  if (!data.items.length) return <p className="py-6 text-center text-sm text-muted-foreground">No payments yet. Your receipts appear here once you pay for a booking.</p>;

  const pages = Math.ceil(data.total / data.limit);
  return (
    <div>
      <div className="flex items-baseline justify-between rounded-2xl bg-primary-soft px-4 py-3">
        <p className="text-sm font-semibold text-primary">
          {data.total} {data.total === 1 ? "payment" : "payments"}
        </p>
        <p className="text-lg font-extrabold text-primary">₹{data.totalPaid.toLocaleString("en-IN")}</p>
      </div>
      <ul className="mt-2 divide-y divide-border">
        {data.items.map((r) => (
          <ReceiptRow key={r.id} r={r} showBooking onError={setError} />
        ))}
      </ul>
      {error ? <p className="mt-2 text-xs font-semibold text-destructive">{error}</p> : null}
      {pages > 1 ? (
        <div className="mt-3 flex items-center justify-center gap-4 text-sm">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className={cn("font-bold text-primary", page <= 1 && "opacity-40")}>
            ← Newer
          </button>
          <span className="text-muted-foreground">
            Page {page} of {pages}
          </span>
          <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)} className={cn("font-bold text-primary", page >= pages && "opacity-40")}>
            Older →
          </button>
        </div>
      ) : null}
    </div>
  );
}
