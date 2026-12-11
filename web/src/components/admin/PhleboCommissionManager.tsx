import { useEffect, useState } from "react";
import { AlertTriangle, Banknote, Truck } from "lucide-react";
import { TableEmptyState, TableLoadingState, TableShell, Td, Th } from "@/components/admin/AdminTable";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { ActionButton } from "@/components/ui-kit/ActionButton";
import { WITHDRAWAL_STATUS_LABELS, WITHDRAWAL_STATUS_TONES, formatPaise, type WithdrawalStatus } from "@/lib/partner-api";
import type { PhleboCommissionApi, PhleboCommissionOverview, PhleboLedger, PhleboWithdrawalDetail, PhleboWithdrawalRow } from "@/lib/phlebo-commission-api";
import { cn } from "@/lib/utils";

const inputClass = "h-10 w-full rounded-lg border border-border bg-muted px-3 text-sm focus:outline-none";
const errorText = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "—");
const validRate = (v: string) => v.trim() === "" || (/^\d{1,2}(\.\d{1,2})?$/.test(v.trim()) && Number(v) <= 50);

const ENTRY_LABELS: Record<string, string> = {
  EARNING: "Earned",
  REVERSAL: "Reversed (booking cancelled / refunded)",
  WITHDRAWAL: "Withdrawal",
  WITHDRAWAL_RETURNED: "Withdrawal returned",
  ADJUSTMENT: "Adjustment",
};

/**
 * Phlebotomist commission on the add-on tests they add at the patient's door. The lab portal manages its own
 * phlebotomists; admin manages everyone (and the hold period / minimum withdrawal).
 */
export function PhleboCommissionManager({ api, isAdmin = false }: { api: PhleboCommissionApi; isAdmin?: boolean }) {
  const [tab, setTab] = useState<"rates" | "withdrawals">("rates");
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["rates", "Rates & balances"],
            ["withdrawals", "Withdrawal requests"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={cn("rounded-full border px-4 py-1.5 text-sm font-semibold", tab === k ? "border-primary bg-primary-soft text-primary" : "border-border bg-card text-foreground/75 hover:bg-muted")}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "rates" ? <RatesTab api={api} isAdmin={isAdmin} /> : <WithdrawalsTab api={api} isAdmin={isAdmin} />}
    </div>
  );
}

// ---------------------------------------------------------------- rates & balances

function RatesTab({ api, isAdmin }: { api: PhleboCommissionApi; isAdmin: boolean }) {
  const [data, setData] = useState<PhleboCommissionOverview | null>(null);
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const load = () =>
    api
      .overview()
      .then(setData)
      .catch((err) => setError(errorText(err, "Couldn't load phlebotomists")));
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!data) return error ? <p className="text-sm font-semibold text-destructive">{error}</p> : <div className="h-40 animate-pulse rounded-2xl bg-muted" />;
  const fallback = data.defaultPercent ?? data.adminDefaultPercent;
  const cols = isAdmin ? 8 : 7;

  return (
    <div className="space-y-5">
      <div className="grid gap-4 lg:grid-cols-2">
        <DefaultRateCard data={data} isAdmin={isAdmin} onSave={async (v) => setData(await api.setDefaultRate(v))} />
        {isAdmin ? <SettingsCard data={data} api={api} onSaved={load} /> : <HowItWorks data={data} />}
      </div>
      {error ? <p className="text-sm font-semibold text-destructive">{error}</p> : null}
      <TableShell>
        <thead>
          <tr>
            <Th>Phlebotomist</Th>
            {isAdmin ? <Th>Lab</Th> : null}
            <Th>Commission %</Th>
            <Th>Earned</Th>
            <Th>On hold</Th>
            <Th>Withdrawable</Th>
            <Th>Balance</Th>
            <Th />
          </tr>
        </thead>
        <tbody>
          {data.phlebotomists.length === 0 ? (
            <TableEmptyState icon={Truck} message="No phlebotomists yet." colSpan={cols} />
          ) : (
            data.phlebotomists.map((p) => (
              <tr key={p.id} className={cn("transition-colors hover:bg-muted/40", openId === p.id && "bg-primary-soft/40")}>
                <Td className="whitespace-nowrap">
                  <p className="font-semibold">{p.name ?? "—"}</p>
                  <p className="text-xs text-muted-foreground">
                    {p.employeeCode} · {p.phone}
                  </p>
                </Td>
                {isAdmin ? <Td className="whitespace-nowrap text-muted-foreground">{p.lab?.name ?? "Central"}</Td> : null}
                <Td>
                  <RateInput
                    value={p.ownPercent}
                    placeholder={`${isAdmin && p.lab ? p.effectivePercent : fallback}% (default)`}
                    onSave={async (v) => setData(await api.setRate(p.id, v))}
                  />
                </Td>
                <Td className="whitespace-nowrap">{formatPaise(p.totals.earnedPaise)}</Td>
                <Td className="whitespace-nowrap text-muted-foreground">{formatPaise(p.totals.pendingPaise)}</Td>
                <Td className="whitespace-nowrap font-semibold">{formatPaise(Math.max(0, p.totals.availablePaise))}</Td>
                <Td className="whitespace-nowrap font-bold">{formatPaise(p.totals.balancePaise)}</Td>
                <Td>
                  <button type="button" onClick={() => setOpenId(openId === p.id ? null : p.id)} className="text-xs font-bold text-primary hover:underline">
                    {openId === p.id ? "Close" : "Ledger"}
                  </button>
                </Td>
              </tr>
            ))
          )}
        </tbody>
      </TableShell>
      {openId ? <LedgerPanel key={openId} api={api} phlebotomistId={openId} onChanged={load} /> : null}
    </div>
  );
}

function DefaultRateCard({ data, isAdmin, onSave }: { data: PhleboCommissionOverview; isAdmin: boolean; onSave: (v: number | null) => Promise<void> }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <p className="text-sm font-extrabold">{isAdmin ? "Default % for central phlebotomists" : "Default % for your phlebotomists"}</p>
      <p className="mt-1 text-xs text-muted-foreground">
        Applies to every phlebotomist without their own rate.{" "}
        {isAdmin ? "Each lab sets its own default in its portal." : `Not set: MD Path Lab's default (${data.adminDefaultPercent}%) applies.`} 0 = no commission.
      </p>
      <div className="mt-3 max-w-[12rem]">
        <RateInput value={data.defaultPercent} placeholder={isAdmin ? "0" : `${data.adminDefaultPercent}% (MD Path Lab)`} onSave={onSave} allowClear={!isAdmin} />
      </div>
    </div>
  );
}

function HowItWorks({ data }: { data: PhleboCommissionOverview }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5 text-sm shadow-sm">
      <p className="font-extrabold">How it works</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
        <li>A phlebotomist earns their % only on the extra tests they add at the patient&apos;s door, once the patient confirms them.</li>
        <li>It is earned when the report is ready and can be withdrawn after {data.holdDays} days. A cancelled or refunded booking is taken back.</li>
        <li>They ask for a withdrawal (min ₹{data.minWithdrawalRupees}) in the app; you approve, transfer from your bank and record the UTR.</li>
      </ul>
    </div>
  );
}

function SettingsCard({ data, api, onSaved }: { data: PhleboCommissionOverview; api: PhleboCommissionApi; onSaved: () => unknown }) {
  const [hold, setHold] = useState(String(data.holdDays));
  const [min, setMin] = useState(String(data.minWithdrawalRupees));
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  async function save() {
    setMessage(null);
    try {
      await api.updateSettings({ holdDays: Number(hold), minWithdrawalRupees: Number(min) });
      setMessage({ ok: true, text: "Saved" });
      onSaved();
    } catch (err) {
      setMessage({ ok: false, text: errorText(err, "Couldn't save") });
    }
  }
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <p className="text-sm font-extrabold">Withdrawal rules (all phlebotomists)</p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <label className="text-xs font-bold text-muted-foreground">
          Hold period (days)
          <input value={hold} onChange={(e) => setHold(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className={`${inputClass} mt-1`} />
        </label>
        <label className="text-xs font-bold text-muted-foreground">
          Minimum withdrawal (₹)
          <input value={min} onChange={(e) => setMin(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className={`${inputClass} mt-1`} />
        </label>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <ActionButton size="sm" variant="navy" onClick={save} disabled={!hold || !min}>
          Save
        </ActionButton>
        {message ? <span className={message.ok ? "text-xs font-semibold text-success" : "text-xs font-semibold text-destructive"}>{message.text}</span> : null}
      </div>
    </div>
  );
}

/** A % box that saves on Enter / blur; empty clears it (the default applies). */
function RateInput({ value, placeholder, onSave, allowClear = true }: { value: number | null; placeholder: string; onSave: (v: number | null) => Promise<void>; allowClear?: boolean }) {
  const [text, setText] = useState(value == null ? "" : String(value));
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState("");
  useEffect(() => setText(value == null ? "" : String(value)), [value]);

  async function commit() {
    const current = value == null ? "" : String(value);
    if (text.trim() === current) return;
    if (!validRate(text) || (!allowClear && text.trim() === "")) {
      setState("error");
      setError("0–50, up to 2 decimals");
      return;
    }
    setState("saving");
    try {
      await onSave(text.trim() === "" ? null : Number(text));
      setState("saved");
      setTimeout(() => setState("idle"), 1500);
    } catch (err) {
      setState("error");
      setError(errorText(err, "Couldn't save"));
    }
  }

  return (
    <div className="min-w-[9rem]">
      <div className="flex items-center gap-1.5">
        <input
          value={text}
          onChange={(e) => {
            setText(e.target.value.replace(/[^\d.]/g, ""));
            setState("idle");
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
          inputMode="decimal"
          placeholder={placeholder}
          className="h-9 w-full min-w-0 rounded-lg border border-border bg-muted px-2.5 text-sm font-semibold focus:border-primary focus:outline-none"
        />
        <span className="text-xs font-bold text-muted-foreground">%</span>
      </div>
      {state === "saving" ? <p className="mt-0.5 text-[11px] text-muted-foreground">Saving…</p> : null}
      {state === "saved" ? <p className="mt-0.5 text-[11px] font-semibold text-success">Saved</p> : null}
      {state === "error" ? <p className="mt-0.5 text-[11px] font-semibold text-destructive">{error}</p> : null}
    </div>
  );
}

function LedgerPanel({ api, phlebotomistId, onChanged }: { api: PhleboCommissionApi; phlebotomistId: string; onChanged: () => unknown }) {
  const [data, setData] = useState<PhleboLedger | null>(null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api
      .ledger(phlebotomistId)
      .then(setData)
      .catch((err) => setMessage({ ok: false, text: errorText(err, "Couldn't load the ledger") }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phlebotomistId]);

  async function adjust() {
    setMessage(null);
    try {
      setData(await api.adjust(phlebotomistId, Number(amount), reason.trim()));
      setAmount("");
      setReason("");
      setMessage({ ok: true, text: "Adjustment added" });
      onChanged();
    } catch (err) {
      setMessage({ ok: false, text: errorText(err, "Couldn't add the adjustment") });
    }
  }

  if (!data) return message ? <p className="text-sm font-semibold text-destructive">{message.text}</p> : <div className="h-32 animate-pulse rounded-2xl bg-muted" />;
  const p = data.phlebotomist;
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-extrabold">{p?.user.name ?? "Phlebotomist"} — ledger</p>
          <p className="text-xs text-muted-foreground">
            {p?.bankAccount ? `Bank: ${p.bankAccount.accountHolderName} · ••${p.bankAccount.accountLast4} · ${p.bankAccount.ifsc}` : "No bank account added yet"}
          </p>
        </div>
        <p className="text-sm">
          Balance <b>{formatPaise(data.totals.balancePaise)}</b> · withdrawable <b>{formatPaise(Math.max(0, data.totals.availablePaise))}</b>
        </p>
      </div>
      {data.entries.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">Nothing yet — earnings appear here once a booking with their add-on tests has its report ready.</p>
      ) : (
        <ul className="mt-4 divide-y divide-border text-sm">
          {data.entries.map((e) => (
            <li key={e.id} className="flex flex-wrap items-start justify-between gap-2 py-2.5">
              <div className="min-w-0">
                <p className="font-semibold">
                  {ENTRY_LABELS[e.type] ?? e.type}
                  {e.order ? <span className="font-normal text-muted-foreground"> · {e.order.orderNumber}</span> : null}
                </p>
                <p className="text-xs text-muted-foreground">
                  {e.breakdown?.length ? `${e.breakdown.map((t) => `${t.name} ₹${t.priceRupees}`).join(", ")} · ${Number(e.ratePercent)}% · ` : ""}
                  {fmt(e.createdAt)}
                  {e.type === "EARNING" && new Date(e.availableAt) > new Date() ? ` · withdrawable from ${fmt(e.availableAt)}` : ""}
                  {e.note && e.type !== "EARNING" ? ` · ${e.note}` : ""}
                </p>
              </div>
              <span className={cn("shrink-0 font-bold", e.amountPaise < 0 ? "text-destructive" : "text-success")}>
                {e.amountPaise < 0 ? "−" : "+"}
                {formatPaise(Math.abs(e.amountPaise))}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-border pt-4">
        <label className="grid w-full max-w-[11rem] gap-1 text-xs font-semibold text-muted-foreground">
          Adjustment amount (₹)
          <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.-]/g, ""))} placeholder="e.g. 100 or -100" className={inputClass} />
        </label>
        <label className="grid w-full max-w-md gap-1 text-xs font-semibold text-muted-foreground">
          Reason
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason for the adjustment" className={inputClass} />
        </label>
        <ActionButton size="sm" variant="outline" onClick={adjust} disabled={!amount || Number(amount) === 0 || Number.isNaN(Number(amount)) || reason.trim().length < 3}>
          Add adjustment
        </ActionButton>
      </div>
      {message ? <p className={message.ok ? "mt-2 text-sm font-semibold text-success" : "mt-2 text-sm font-semibold text-destructive"}>{message.text}</p> : null}
    </div>
  );
}

// ---------------------------------------------------------------- withdrawals

const STATUS_FILTERS: (WithdrawalStatus | undefined)[] = ["REQUESTED", "APPROVED", "PAID", "REJECTED", "CANCELLED", undefined];

function WithdrawalsTab({ api, isAdmin }: { api: PhleboCommissionApi; isAdmin: boolean }) {
  const [status, setStatus] = useState<WithdrawalStatus | undefined>("REQUESTED");
  const [rows, setRows] = useState<PhleboWithdrawalRow[]>([]);
  const [counts, setCounts] = useState<Partial<Record<WithdrawalStatus, number>>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    setError("");
    return api
      .withdrawals(status)
      .then((r) => {
        setRows(r.items);
        setCounts(r.counts);
      })
      .catch((err) => setError(errorText(err, "Couldn't load withdrawals")))
      .finally(() => setLoading(false));
  };
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const cols = isAdmin ? 6 : 5;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {STATUS_FILTERS.map((s) => (
          <button
            key={s ?? "all"}
            type="button"
            onClick={() => {
              setStatus(s);
              setOpenId(null);
            }}
            className={cn("rounded-lg border px-3 py-1.5 text-xs font-bold", status === s ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground/75 hover:bg-muted")}
          >
            {s ? WITHDRAWAL_STATUS_LABELS[s] : "All"}
            {s && counts[s] ? ` (${counts[s]})` : ""}
          </button>
        ))}
      </div>
      {error ? <p className="text-sm font-semibold text-destructive">{error}</p> : null}
      <TableShell>
        <thead>
          <tr>
            <Th>Phlebotomist</Th>
            {isAdmin ? <Th>Lab</Th> : null}
            <Th>Amount</Th>
            <Th>Account</Th>
            <Th>Requested</Th>
            <Th>Status</Th>
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <TableLoadingState colSpan={cols} />
          ) : rows.length === 0 ? (
            <TableEmptyState icon={Banknote} message="No withdrawals here." colSpan={cols} />
          ) : (
            rows.map((w) => (
              <tr key={w.id} className={cn("cursor-pointer transition-colors hover:bg-muted/40", openId === w.id && "bg-primary-soft/40")} onClick={() => setOpenId(openId === w.id ? null : w.id)}>
                <Td className="font-semibold whitespace-nowrap">
                  {w.phlebotomist.user.name ?? "—"} <span className="text-xs text-muted-foreground">({w.phlebotomist.employeeCode})</span>
                </Td>
                {isAdmin ? <Td className="whitespace-nowrap text-muted-foreground">{w.phlebotomist.lab?.name.trim() ?? "Central"}</Td> : null}
                <Td className="font-bold whitespace-nowrap">{formatPaise(w.amountPaise)}</Td>
                <Td className="whitespace-nowrap text-muted-foreground">
                  ••{w.accountLast4} · {w.ifsc}
                </Td>
                <Td className="whitespace-nowrap text-muted-foreground">{fmt(w.createdAt)}</Td>
                <Td>
                  <StatusBadge tone={WITHDRAWAL_STATUS_TONES[w.status]}>{WITHDRAWAL_STATUS_LABELS[w.status]}</StatusBadge>
                </Td>
              </tr>
            ))
          )}
        </tbody>
      </TableShell>
      {openId ? <WithdrawalDetail api={api} id={openId} onChanged={load} /> : null}
    </div>
  );
}

function WithdrawalDetail({ api, id, onChanged }: { api: PhleboCommissionApi; id: string; onChanged: () => Promise<unknown> }) {
  const [w, setW] = useState<PhleboWithdrawalDetail | null>(null);
  const [reason, setReason] = useState("");
  const [utr, setUtr] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setW(null);
    setMessage(null);
    api
      .withdrawal(id)
      .then(setW)
      .catch((err) => setMessage({ ok: false, text: errorText(err, "Couldn't load the withdrawal") }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function act(fn: () => Promise<PhleboWithdrawalDetail>, done: string) {
    setBusy(true);
    setMessage(null);
    try {
      setW(await fn());
      setMessage({ ok: true, text: done });
      setReason("");
      setUtr("");
      await onChanged();
    } catch (err) {
      setMessage({ ok: false, text: errorText(err, "Couldn't update the withdrawal") });
    } finally {
      setBusy(false);
    }
  }

  if (!w) return message ? <p className="text-sm font-semibold text-destructive">{message.text}</p> : <div className="h-40 animate-pulse rounded-2xl bg-muted" />;
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-1.5 text-sm">
          <h3 className="text-sm font-extrabold tracking-wide text-muted-foreground uppercase">Transfer details</h3>
          <Row label="Pay to" value={w.accountHolderName} />
          <Row label="Account number" value={w.accountNumber ?? `••${w.accountLast4} (ask them to re-enter it)`} mono />
          <Row label="IFSC" value={w.ifsc} mono />
          <Row label="Amount to transfer" value={formatPaise(w.amountPaise)} strong />
          {w.utr ? <Row label="UTR" value={w.utr} mono /> : null}
          {w.note ? <Row label="Note" value={w.note} /> : null}
        </div>
        <div className="space-y-1.5 text-sm">
          <h3 className="text-sm font-extrabold tracking-wide text-muted-foreground uppercase">Phlebotomist</h3>
          <Row label="Name" value={`${w.phlebotomist.user.name ?? "—"} (${w.phlebotomist.employeeCode})`} />
          <Row label="Mobile" value={w.phlebotomist.user.phone} />
          <Row label="Balance now" value={formatPaise(w.totals.balancePaise)} />
          <Row label="Earned / reversed" value={`${formatPaise(w.totals.earnedPaise)} / ${formatPaise(w.totals.reversedPaise)}`} />
        </div>
      </div>
      {w.status === "REQUESTED" || w.status === "APPROVED" ? (
        <div className="mt-5 space-y-3 border-t border-border pt-4">
          {w.phlebotomist.status !== "ACTIVE" ? (
            <p className="flex items-center gap-2 text-xs font-semibold text-warning">
              <AlertTriangle className="h-4 w-4" /> This phlebotomist is {w.phlebotomist.status.toLowerCase()} — check before paying.
            </p>
          ) : null}
          {w.status === "REQUESTED" ? (
            <ActionButton size="sm" variant="navy" disabled={busy} onClick={() => act(() => api.approve(w.id), "Approved — now make the transfer and record the UTR")}>
              Approve
            </ActionButton>
          ) : (
            <div className="flex flex-wrap items-end gap-2">
              <label className="grid w-full max-w-xs gap-1 text-xs font-semibold text-muted-foreground">
                UTR / transaction ref
                <input value={utr} onChange={(e) => setUtr(e.target.value.toUpperCase())} placeholder="Bank reference (UTR) after transferring" className={inputClass} />
              </label>
              <ActionButton size="sm" disabled={busy || utr.trim().length < 6} onClick={() => act(() => api.markPaid(w.id, utr.trim()), "Marked as paid")}>
                Mark as paid
              </ActionButton>
            </div>
          )}
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid w-full max-w-md gap-1 text-xs font-semibold text-muted-foreground">
              Reason for not processing
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Shown in the app" className={inputClass} />
            </label>
            <ActionButton size="sm" variant="outline" disabled={busy || reason.trim().length < 3} onClick={() => act(() => api.reject(w.id, reason.trim()), "Not processed — the amount is back in their balance")}>
              Don&apos;t process
            </ActionButton>
          </div>
        </div>
      ) : null}
      {message ? <p className={message.ok ? "mt-3 text-sm font-semibold text-success" : "mt-3 text-sm font-semibold text-destructive"}>{message.text}</p> : null}
    </div>
  );
}

function Row({ label, value, mono, strong }: { label: string; value: string; mono?: boolean; strong?: boolean }) {
  return (
    <p className="flex justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("text-right", mono && "font-mono", strong ? "font-extrabold" : "font-semibold")}>{value}</span>
    </p>
  );
}
