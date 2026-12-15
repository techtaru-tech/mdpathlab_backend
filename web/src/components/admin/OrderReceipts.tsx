import { useEffect, useState } from "react";
import { Download, Eye, IndianRupee, Mail, MessageCircle, MessageSquare, Printer } from "lucide-react";
import { ActionButton } from "@/components/ui-kit/ActionButton";
import {
  AdminApiError,
  adminOrdersApi,
  adminReceiptsApi,
  RECEIPT_MODE_LABEL,
  type AdminOrder,
  type AdminReceipt,
  type ReceiptChannel,
  type ReceiptDelivery,
} from "@/lib/admin-api";

const CHANNEL_LABEL: Record<ReceiptChannel, string> = { EMAIL: "Email", SMS: "SMS", WHATSAPP: "WhatsApp" };
const CHANNEL_ICON = { EMAIL: Mail, SMS: MessageSquare, WHATSAPP: MessageCircle } as const;

const errorText = (err: unknown, fallback: string) => (err instanceof AdminApiError || err instanceof Error ? err.message || fallback : fallback);

/** Where the receipts come from: admin's endpoints by default, the lab portal passes its own. */
export type OrderReceiptsApi = {
  list: (orderId: string) => Promise<AdminReceipt[]>;
  recordPayment: (orderId: string, mode: "CASH" | "UPI") => Promise<unknown>;
  send: (receiptId: string, channel: ReceiptChannel) => Promise<ReceiptDelivery>;
  view: (r: Pick<AdminReceipt, "id">) => Promise<void>;
  print: (r: Pick<AdminReceipt, "id">) => Promise<void>;
  download: (r: Pick<AdminReceipt, "id" | "receiptNumber">) => Promise<void>;
};

const ADMIN_API: OrderReceiptsApi = {
  list: (id) => adminOrdersApi.receipts(id),
  recordPayment: (id, mode) => adminOrdersApi.recordPayment(id, mode),
  send: (id, channel) => adminReceiptsApi.send(id, channel),
  view: (r) => adminReceiptsApi.view(r),
  print: (r) => adminReceiptsApi.print(r),
  download: (r) => adminReceiptsApi.download(r),
};

/** The booking fields this card needs (admin's and the lab's booking both have them). */
type ReceiptOrder = Pick<AdminOrder, "id" | "orderNumber" | "status" | "paymentMethod" | "total"> & {
  paymentStatus?: string;
  collectedAmount?: number | null;
  addOnTotal?: number | null;
  user: { phone: string };
};

/** What admin can still record as received on this booking (the same amounts the phlebotomist app records). */
function amountDue(order: ReceiptOrder): number {
  if (order.status === "CANCELLED" || order.status === "PENDING_PAYMENT" || (order.collectedAmount ?? null) !== null) return 0;
  return order.paymentMethod === "COD" ? order.total : (order.addOnTotal ?? 0);
}

function DeliveryLine({ d }: { d: ReceiptDelivery }) {
  const tone = d.status === "SENT" ? "text-success" : d.status === "FAILED" ? "text-destructive" : "text-muted-foreground";
  const label = { SENT: "Sent", FAILED: "Failed", SKIPPED: "Not sent", PENDING: "Sending" }[d.status];
  return (
    <p className="text-xs">
      <span className={`font-bold ${tone}`}>{label}</span> · {CHANNEL_LABEL[d.channel]} to {d.to} · {new Date(d.createdAt).toLocaleString("en-IN")} ·{" "}
      {d.sentBy === "SYSTEM" ? "automatic" : d.sentBy}
      {d.error ? <span className="block text-destructive">{d.error}</span> : null}
    </p>
  );
}

/**
 * Admin booking screen → Payment receipts: one receipt per payment received, each with its own number. View, print,
 * download, and resend by email / SMS / WhatsApp, with where each was sent. Also records cash / UPI taken at the
 * centre, which issues the receipt.
 */
export function OrderReceipts({ order, onPaymentRecorded, api = ADMIN_API }: { order: ReceiptOrder; onPaymentRecorded: () => void; api?: OrderReceiptsApi }) {
  const [receipts, setReceipts] = useState<AdminReceipt[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const due = amountDue(order);

  function load() {
    api
      .list(order.id)
      .then(setReceipts)
      .catch((err) => {
        setReceipts([]);
        setMessage({ ok: false, text: errorText(err, "Couldn't load the receipts") });
      });
  }
  // Reload when the booking changes (e.g. a payment recorded elsewhere on the page).
  useEffect(load, [order.id, order.paymentStatus, order.collectedAmount]);

  async function run(key: string, action: () => Promise<void>, fallback: string) {
    setBusy(key);
    setMessage(null);
    try {
      await action();
    } catch (err) {
      setMessage({ ok: false, text: errorText(err, fallback) });
    } finally {
      setBusy(null);
    }
  }

  function send(r: AdminReceipt, channel: ReceiptChannel) {
    const to = channel === "EMAIL" ? "the patient's email" : order.user.phone;
    if (!window.confirm(`Send receipt ${r.receiptNumber} to ${to} by ${CHANNEL_LABEL[channel]}?`)) return;
    void run(
      `${r.id}:${channel}`,
      async () => {
        const d = await api.send(r.id, channel);
        setMessage(
          d.status === "SENT"
            ? { ok: true, text: `Receipt ${r.receiptNumber} sent by ${CHANNEL_LABEL[channel]} to ${d.to}.` }
            : { ok: false, text: d.error ?? `Not sent by ${CHANNEL_LABEL[channel]}.` },
        );
        load();
      },
      "Couldn't send the receipt",
    );
  }

  function recordPayment(mode: "CASH" | "UPI") {
    if (!window.confirm(`Record ₹${due} received by ${mode === "CASH" ? "cash" : "UPI"} for ${order.orderNumber}? The patient gets the receipt.`)) return;
    void run(
      `record:${mode}`,
      async () => {
        await api.recordPayment(order.id, mode);
        setMessage({ ok: true, text: `₹${due} recorded. The receipt has been issued.` });
        onPaymentRecorded();
      },
      "Couldn't record the payment",
    );
  }

  return (
    <div className="mt-5 rounded-xl border border-border bg-muted/50 p-4">
      <p className="text-xs font-bold tracking-wide text-muted-foreground uppercase">Payment receipts</p>

      {due > 0 ? (
        <div className="mt-3 rounded-lg border border-dashed border-primary/30 bg-card p-3">
          <p className="text-sm font-semibold">
            ₹{due} {order.paymentMethod === "COD" ? "to be paid" : "due for tests added at collection"}
          </p>
          <p className="text-xs text-muted-foreground">Received it at the centre or outside the phlebotomist app? Record it here to issue the receipt.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <ActionButton type="button" variant="navy" size="sm" disabled={busy !== null} onClick={() => recordPayment("CASH")}>
              <IndianRupee className="h-4 w-4" /> {busy === "record:CASH" ? "Recording…" : "Received in cash"}
            </ActionButton>
            <ActionButton type="button" variant="outline" size="sm" disabled={busy !== null} onClick={() => recordPayment("UPI")}>
              {busy === "record:UPI" ? "Recording…" : "Received by UPI"}
            </ActionButton>
          </div>
        </div>
      ) : null}

      {receipts === null ? (
        <p className="mt-2 text-sm text-muted-foreground">Loading…</p>
      ) : receipts.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">No payment received on this booking yet.</p>
      ) : (
        <div className="mt-3 space-y-3">
          {receipts.map((r) => (
            <div key={r.id} className="rounded-lg border border-border bg-card p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-bold">
                  {r.receiptNumber} <span className="font-normal text-muted-foreground">· {RECEIPT_MODE_LABEL[r.mode]}</span>
                </p>
                <p className="text-sm font-extrabold">₹{r.amount.toLocaleString("en-IN")}</p>
              </div>
              <p className="text-xs text-muted-foreground">
                {new Date(r.paidAt).toLocaleString("en-IN")}
                {r.reference ? ` · ${r.reference}` : ""}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <ActionButton type="button" variant="outline" size="sm" className="h-8 px-3 text-xs" disabled={busy !== null} onClick={() => void run(`${r.id}:view`, () => api.view(r), "Couldn't open the receipt")}>
                  <Eye className="h-3.5 w-3.5" /> View
                </ActionButton>
                <ActionButton type="button" variant="outline" size="sm" className="h-8 px-3 text-xs" disabled={busy !== null} onClick={() => void run(`${r.id}:print`, () => api.print(r), "Couldn't print the receipt")}>
                  <Printer className="h-3.5 w-3.5" /> {busy === `${r.id}:print` ? "Preparing…" : "Print"}
                </ActionButton>
                <ActionButton type="button" variant="outline" size="sm" className="h-8 px-3 text-xs" disabled={busy !== null} onClick={() => void run(`${r.id}:download`, () => api.download(r), "Couldn't download the receipt")}>
                  <Download className="h-3.5 w-3.5" /> Download
                </ActionButton>
                {(["WHATSAPP", "SMS", "EMAIL"] as const).map((c) => {
                  const Icon = CHANNEL_ICON[c];
                  return (
                    <ActionButton key={c} type="button" variant="ghost" size="sm" className="h-8 px-3 text-xs" disabled={busy !== null} onClick={() => send(r, c)}>
                      <Icon className="h-3.5 w-3.5" /> {busy === `${r.id}:${c}` ? "Sending…" : CHANNEL_LABEL[c]}
                    </ActionButton>
                  );
                })}
              </div>
              {r.deliveries.length ? (
                <div className="mt-2 space-y-1 border-t border-dashed border-border pt-2">
                  {r.deliveries.map((d) => (
                    <DeliveryLine key={d.id} d={d} />
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}

      {message ? <p className={message.ok ? "mt-2 text-xs font-semibold text-success" : "mt-2 text-xs font-semibold text-destructive"}>{message.text}</p> : null}
    </div>
  );
}
