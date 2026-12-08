import { useState } from "react";
import { ActionButton } from "@/components/ui-kit/ActionButton";
import { formatPaise } from "@/lib/partner-api";
import { rankBySearch } from "@/lib/search";
import { adminLabSettlementsApi, feeLabel, type Fee, type FeeType, type LabSettlementDetail, type SettlementEntry } from "@/lib/lab-settlements-api";
import { cn } from "@/lib/utils";

const inputClass = "h-10 w-full rounded-lg border border-border bg-muted px-3 text-sm focus:outline-none";
const errorText = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);
const fmtDate = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

const ENTRY_LABELS: Record<SettlementEntry["type"], string> = {
  ORDER: "Booking",
  ORDER_REVERSAL: "Booking reversed (cancelled / refunded)",
  PAYOUT_TO_LAB: "Paid to the lab",
  PAYMENT_FROM_LAB: "Received from the lab",
  ADJUSTMENT: "Adjustment",
};

/** Who owes whom, in words — from the side reading it. */
function balanceText(paise: number, viewer: "admin" | "lab") {
  if (paise === 0) return "All settled";
  const owesLab = paise > 0;
  if (viewer === "admin") return owesLab ? `MD Path Lab owes the lab ${formatPaise(paise)}` : `The lab owes MD Path Lab ${formatPaise(-paise)}`;
  return owesLab ? `MD Path Lab owes you ${formatPaise(paise)}` : `You owe MD Path Lab ${formatPaise(-paise)}`;
}

/**
 * One lab's settlement with MD Path Lab: its fee, per-test fees, totals and statement. Admin (editable) passes
 * `onChange` with the refreshed detail; the lab portal shows it read-only.
 */
export function LabSettlementPanel({ detail, viewer, onChange }: { detail: LabSettlementDetail; viewer: "admin" | "lab"; onChange?: (d: LabSettlementDetail) => void }) {
  const t = detail.totals;
  const editable = viewer === "admin" && !!onChange;
  return (
    <div className="space-y-5">
      <div className={cn("rounded-2xl border p-5 shadow-sm", t.balancePaise === 0 ? "border-border bg-card" : t.balancePaise > 0 ? "border-success/30 bg-success/5" : "border-warning/40 bg-warning/5")}>
        <p className="text-xs font-bold tracking-wide text-muted-foreground uppercase">Balance</p>
        <p className="mt-1 text-2xl font-extrabold">{balanceText(t.balancePaise, viewer)}</p>
        <p className="mt-1 text-xs text-muted-foreground">Counts bookings placed from {fmtDate(detail.startsAt)} whose report is ready.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Bookings" value={String(t.bookings)} />
        <Stat label="Tests done (list price)" value={formatPaise(t.testsPaise)} />
        <Stat label="MD Path Lab fee" value={formatPaise(t.feePaise)} />
        <Stat label={viewer === "admin" ? "Lab's earning" : "Your earning"} value={formatPaise(t.labEarningPaise)} />
        <Stat label={viewer === "admin" ? "Collected by the lab" : "Collected by you"} value={formatPaise(t.heldByLabPaise)} hint="Cash at the door by its own phlebotomist, or paid at the lab" />
        <Stat label={viewer === "admin" ? "Paid to the lab" : "Paid to you"} value={formatPaise(t.paidToLabPaise)} />
        <Stat label={viewer === "admin" ? "Received from the lab" : "Paid by you"} value={formatPaise(t.paidByLabPaise)} />
        <Stat label="Adjustments" value={formatPaise(t.adjustmentsPaise)} />
      </div>

      <FeeCard detail={detail} editable={editable} onChange={onChange} viewer={viewer} />
      {editable ? <MoneyCard detail={detail} onChange={onChange!} /> : null}
      <Statement entries={detail.entries} viewer={viewer} />
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3" title={hint}>
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-base font-extrabold">{value}</p>
    </div>
  );
}

function FeeEditor({ value, onSave, allowClear, placeholder }: { value: Fee | null; onSave: (fee: Fee | null) => Promise<void>; allowClear?: boolean; placeholder?: string }) {
  const [type, setType] = useState<FeeType>(value?.type ?? "PERCENT");
  const [text, setText] = useState(value ? String(value.value) : "");
  const [state, setState] = useState<{ ok: boolean; text: string } | null>(null);
  const dirty = (value?.type ?? "PERCENT") !== type || (value ? String(value.value) : "") !== text.trim();
  async function save() {
    setState(null);
    const v = text.trim();
    if (v === "" && !allowClear) return setState({ ok: false, text: "Enter a fee (0 for none)" });
    const n = Number(v);
    if (v !== "" && (!Number.isFinite(n) || n < 0 || (type === "PERCENT" && n > 100))) return setState({ ok: false, text: type === "PERCENT" ? "0–100%" : "₹0 or more" });
    try {
      await onSave(v === "" ? null : { type, value: n });
      setState({ ok: true, text: "Saved" });
    } catch (err) {
      setState({ ok: false, text: errorText(err, "Couldn't save") });
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select value={type} onChange={(e) => setType(e.target.value as FeeType)} className="h-9 rounded-lg border border-border bg-muted px-2 text-sm font-semibold">
        <option value="PERCENT">% of price</option>
        <option value="FLAT">₹ flat per test</option>
      </select>
      <input value={text} onChange={(e) => setText(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" placeholder={placeholder ?? "0"} className="h-9 w-24 rounded-lg border border-border bg-muted px-2.5 text-sm font-semibold focus:outline-none" />
      <ActionButton size="sm" variant="navy" onClick={save} disabled={!dirty}>
        Save
      </ActionButton>
      {allowClear && value ? (
        <button type="button" className="text-xs font-bold text-muted-foreground hover:text-destructive" onClick={() => onSave(null).then(() => setState({ ok: true, text: "Back to default" }), (err) => setState({ ok: false, text: errorText(err, "Couldn't save") }))}>
          Use default
        </button>
      ) : null}
      {state ? <span className={cn("text-xs font-semibold", state.ok ? "text-success" : "text-destructive")}>{state.text}</span> : null}
    </div>
  );
}

function FeeCard({ detail, editable, onChange, viewer }: { detail: LabSettlementDetail; editable: boolean; onChange?: ((d: LabSettlementDetail) => void) | undefined; viewer: "admin" | "lab" }) {
  const [search, setSearch] = useState("");
  const [onlyOwn, setOnlyOwn] = useState(false);
  const labId = detail.lab.id;
  const items = rankBySearch(onlyOwn ? detail.items.filter((i) => i.fee) : detail.items, search, (i) => ({ title: i.name }));
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <p className="text-sm font-extrabold">MD Path Lab&apos;s fee</p>
      <p className="mt-1 text-xs text-muted-foreground">
        Taken from each test {viewer === "admin" ? "the lab does" : "you do"}: a % of its price or a flat ₹ per test. A test below with its own fee uses that instead.
      </p>
      <div className="mt-3">
        {editable ? (
          <FeeEditor key={`${detail.fee.type}:${detail.fee.value}`} value={detail.fee} onSave={async (fee) => onChange!(await adminLabSettlementsApi.setFee(labId, fee!))} />
        ) : (
          <p className="text-lg font-extrabold">{feeLabel(detail.fee)} <span className="text-xs font-semibold text-muted-foreground">(default for every test)</span></p>
        )}
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-border pt-4">
        <p className="text-sm font-bold">Test-wise fees</p>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search tests…" className={`${inputClass} h-9 max-w-xs`} />
        <label className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
          <input type="checkbox" checked={onlyOwn} onChange={(e) => setOnlyOwn(e.target.checked)} /> Only tests with their own fee
        </label>
      </div>
      {detail.items.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">{viewer === "admin" ? "This lab hasn't" : "You haven't"} chosen any tests yet.</p>
      ) : (
        <div className="mt-3 max-h-[28rem] overflow-y-auto rounded-xl border border-border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-muted text-left text-xs font-bold text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Test</th>
                <th className="px-3 py-2">Price</th>
                <th className="px-3 py-2">Fee</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.slice(0, 200).map((i) => (
                <tr key={`${i.itemType}:${i.itemId}`}>
                  <td className="px-3 py-2">
                    <p className="font-semibold">{i.name}</p>
                    <p className="text-[11px] text-muted-foreground">{i.itemType === "PROFILE" ? "Test" : i.itemType === "PARAMETER" ? "Parameter" : i.itemType === "PACKAGE" ? "Package" : "Radiology"}</p>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">₹{i.price}</td>
                  <td className="px-3 py-2">
                    {editable ? (
                      <FeeEditor
                        key={i.fee ? `${i.fee.type}:${i.fee.value}` : "none"}
                        value={i.fee}
                        allowClear
                        placeholder="default"
                        onSave={async (fee) => onChange!(await adminLabSettlementsApi.setItemFee(labId, i.itemType, i.itemId, fee))}
                      />
                    ) : (
                      <span className={cn("font-semibold", !i.fee && "text-muted-foreground")}>{i.fee ? feeLabel(i.fee) : `${feeLabel(detail.fee)} (default)`}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {items.length === 0 ? <p className="p-3 text-sm text-muted-foreground">No test matches.</p> : null}
        </div>
      )}
    </div>
  );
}

function MoneyCard({ detail, onChange }: { detail: LabSettlementDetail; onChange: (d: LabSettlementDetail) => void }) {
  const [direction, setDirection] = useState<"TO_LAB" | "FROM_LAB">(detail.totals.balancePaise < 0 ? "FROM_LAB" : "TO_LAB");
  const [amount, setAmount] = useState("");
  const [utr, setUtr] = useState("");
  const [note, setNote] = useState("");
  const [adjAmount, setAdjAmount] = useState("");
  const [adjReason, setAdjReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  async function run(fn: () => Promise<LabSettlementDetail>, done: string, reset: () => void) {
    setBusy(true);
    setMessage(null);
    try {
      onChange(await fn());
      reset();
      setMessage({ ok: true, text: done });
    } catch (err) {
      setMessage({ ok: false, text: errorText(err, "Couldn't save") });
    } finally {
      setBusy(false);
    }
  }
  const labId = detail.lab.id;
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <p className="text-sm font-extrabold">Record a transfer</p>
      <p className="mt-1 text-xs text-muted-foreground">After the money has moved through the bank, record it here with its UTR so the balance stays right.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select value={direction} onChange={(e) => setDirection(e.target.value as "TO_LAB" | "FROM_LAB")} className="h-10 rounded-lg border border-border bg-muted px-2 text-sm font-semibold">
          <option value="TO_LAB">MD Path Lab paid the lab</option>
          <option value="FROM_LAB">The lab paid MD Path Lab</option>
        </select>
        <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" placeholder="Amount ₹" className={`${inputClass} max-w-[9rem]`} />
        <input value={utr} onChange={(e) => setUtr(e.target.value.toUpperCase())} placeholder="UTR / bank reference" className={`${inputClass} max-w-[14rem]`} />
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className={`${inputClass} max-w-xs`} />
        <ActionButton
          size="sm"
          variant="navy"
          disabled={busy || !(Number(amount) > 0) || utr.trim().length < 6}
          onClick={() =>
            run(
              () => adminLabSettlementsApi.transfer(labId, { direction, amountRupees: Number(amount), utr: utr.trim(), ...(note.trim() ? { note: note.trim() } : {}) }),
              "Transfer recorded",
              () => {
                setAmount("");
                setUtr("");
                setNote("");
              },
            )
          }
        >
          Record
        </ActionButton>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4">
        <input value={adjAmount} onChange={(e) => setAdjAmount(e.target.value.replace(/[^\d.-]/g, ""))} placeholder="₹ (+ lab gets more / − less)" className={`${inputClass} max-w-[13rem]`} />
        <input value={adjReason} onChange={(e) => setAdjReason(e.target.value)} placeholder="Reason for the adjustment" className={`${inputClass} max-w-md`} />
        <ActionButton
          size="sm"
          variant="outline"
          disabled={busy || !adjAmount || !Number(adjAmount) || adjReason.trim().length < 3}
          onClick={() =>
            run(() => adminLabSettlementsApi.adjust(labId, Number(adjAmount), adjReason.trim()), "Adjustment added", () => {
              setAdjAmount("");
              setAdjReason("");
            })
          }
        >
          Add adjustment
        </ActionButton>
      </div>
      {message ? <p className={cn("mt-3 text-sm font-semibold", message.ok ? "text-success" : "text-destructive")}>{message.text}</p> : null}
    </div>
  );
}

function Statement({ entries, viewer }: { entries: SettlementEntry[]; viewer: "admin" | "lab" }) {
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <p className="text-sm font-extrabold">Statement</p>
      <p className="mt-1 text-xs text-muted-foreground">
        + means MD Path Lab owes {viewer === "admin" ? "the lab" : "you"} more, − means less. Click a booking to see how it was worked out.
      </p>
      {entries.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">Nothing yet — a booking appears here once its report is ready.</p>
      ) : (
        <ul className="mt-3 divide-y divide-border text-sm">
          {entries.map((e) => (
            <li key={e.id} className="py-2.5">
              <button type="button" className="flex w-full flex-wrap items-start justify-between gap-2 text-left" onClick={() => setOpenId(openId === e.id ? null : e.id)} disabled={!e.breakdown && e.type !== "ORDER_REVERSAL"}>
                <span className="min-w-0">
                  <span className="font-semibold">
                    {viewer === "lab" && e.type === "PAYOUT_TO_LAB" ? "Paid to you" : viewer === "lab" && e.type === "PAYMENT_FROM_LAB" ? "Paid by you" : ENTRY_LABELS[e.type]}
                    {e.order ? <span className="font-normal text-muted-foreground"> · {e.order.orderNumber}</span> : null}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {fmtDate(e.createdAt)}
                    {e.order ? ` · ${e.order.paymentMethod === "ONLINE" ? "paid online" : e.order.collectionType === "CENTER" ? "pay at centre" : "pay on collection"}` : ""}
                    {e.utr ? ` · UTR ${e.utr}` : ""}
                    {e.note ? ` · ${e.note}` : ""}
                  </span>
                </span>
                <span className={cn("shrink-0 font-bold", e.amountPaise < 0 ? "text-destructive" : "text-success")}>
                  {e.amountPaise < 0 ? "−" : "+"}
                  {formatPaise(Math.abs(e.amountPaise))}
                </span>
              </button>
              {openId === e.id && e.testsPaise != null ? (
                <div className="mt-2 space-y-1 rounded-xl bg-muted/60 p-3 text-xs">
                  {(e.breakdown ?? []).map((b, i) => (
                    <p key={i} className="flex justify-between gap-3">
                      <span>
                        {b.name} · ₹{b.priceRupees} · fee {b.feeType === "PERCENT" ? `${b.feeValue}%` : `₹${b.feeValue}`}
                      </span>
                      <span className="font-semibold">−{formatPaise(b.feePaise)}</span>
                    </p>
                  ))}
                  <Line label="Tests (list price)" value={formatPaise(e.testsPaise)} />
                  <Line label="MD Path Lab fee" value={`−${formatPaise(e.feePaise ?? 0)}`} />
                  {e.extrasPaise ? <Line label="Collection / printing" value={`+${formatPaise(e.extrasPaise)}`} /> : null}
                  {e.refundCutPaise ? <Line label="Share of refund" value={`−${formatPaise(e.refundCutPaise)}`} /> : null}
                  <Line label={viewer === "admin" ? "Lab's earning" : "Your earning"} value={formatPaise(e.labEarningPaise ?? 0)} strong />
                  {e.heldByLabPaise ? <Line label={viewer === "admin" ? "Already collected by the lab" : "Already collected by you"} value={`−${formatPaise(e.heldByLabPaise)}`} /> : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <p className={cn("flex justify-between gap-3 border-t border-border/60 pt-1", strong && "font-extrabold")}>
      <span>{label}</span>
      <span>{value}</span>
    </p>
  );
}
