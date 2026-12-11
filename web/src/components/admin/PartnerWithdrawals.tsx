import { useEffect, useState } from "react";
import { AlertTriangle, Banknote } from "lucide-react";
import { TableEmptyState, TableLoadingState, TableShell, Td, Th } from "@/components/admin/AdminTable";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { ActionButton } from "@/components/ui-kit/ActionButton";
import type { AdminWithdrawalDetail, AdminWithdrawalRow } from "@/lib/admin-payouts-api";
import { WITHDRAWAL_STATUS_LABELS, WITHDRAWAL_STATUS_TONES, formatPaise, type WithdrawalStatus } from "@/lib/partner-api";
import { cn } from "@/lib/utils";

/** The calls the withdrawal screens make — admin's (all partners) or a lab's (its own doctors / clinics). */
export type WithdrawalsApi = {
  withdrawals: (status?: WithdrawalStatus) => Promise<{ items: AdminWithdrawalRow[]; counts: Partial<Record<WithdrawalStatus, number>> }>;
  withdrawal: (id: string) => Promise<AdminWithdrawalDetail>;
  approve: (id: string) => Promise<AdminWithdrawalDetail>;
  reject: (id: string, reason: string) => Promise<AdminWithdrawalDetail>;
  markPaid: (id: string, utr: string) => Promise<AdminWithdrawalDetail>;
};

const inputClass = "h-10 w-full rounded-lg border border-border bg-muted px-3 text-sm focus:outline-none";
const errorText = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);
const formatDate = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "—");

const STATUS_FILTERS: (WithdrawalStatus | undefined)[] = ["REQUESTED", "APPROVED", "PAID", "REJECTED", "CANCELLED", undefined];

/** Withdrawal requests: filter by status, open one to see the bank details, approve, record the transfer or decline. */
export function PartnerWithdrawals({ api, showLab = false }: { api: WithdrawalsApi; showLab?: boolean }) {
  const [status, setStatus] = useState<WithdrawalStatus | undefined>("REQUESTED");
  const [rows, setRows] = useState<AdminWithdrawalRow[]>([]);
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

  const cols = showLab ? 7 : 6;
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
            className={cn(
              "rounded-lg border px-3 py-1.5 text-xs font-bold",
              status === s ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground/75 hover:bg-muted",
            )}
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
            <Th>Partner</Th>
            {showLab ? <Th>Lab</Th> : null}
            <Th>Amount</Th>
            <Th>To transfer</Th>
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
                  {w.partner.displayName ?? "—"} <span className="text-xs text-muted-foreground">({w.partner.type === "DOCTOR" ? "Doctor" : "Clinic"})</span>
                </Td>
                {showLab ? <Td className="whitespace-nowrap text-muted-foreground">{w.partner.lab?.name.trim() ?? "Admin"}</Td> : null}
                <Td className="font-bold whitespace-nowrap">{formatPaise(w.amountPaise)}</Td>
                <Td className="whitespace-nowrap">{formatPaise(w.netPaise)}</Td>
                <Td className="whitespace-nowrap text-muted-foreground">
                  ••{w.accountLast4} · {w.ifsc}
                </Td>
                <Td className="whitespace-nowrap text-muted-foreground">{formatDate(w.createdAt)}</Td>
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

function WithdrawalDetail({ api, id, onChanged }: { api: WithdrawalsApi; id: string; onChanged: () => Promise<unknown> }) {
  const [w, setW] = useState<AdminWithdrawalDetail | null>(null);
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

  async function act(fn: () => Promise<AdminWithdrawalDetail>, done: string) {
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
          <Row label="Account number" value={w.accountNumber ?? `••${w.accountLast4} (ask the partner to re-enter it)`} mono />
          <Row label="IFSC" value={w.ifsc} mono />
          <Row label="Amount requested" value={formatPaise(w.amountPaise)} />
          {w.tdsPaise > 0 ? <Row label="TDS deducted" value={formatPaise(w.tdsPaise)} /> : null}
          <Row label="Amount to transfer" value={formatPaise(w.netPaise)} strong />
          {w.utr ? <Row label="UTR" value={w.utr} mono /> : null}
          {w.adminNote ? <Row label="Note" value={w.adminNote} /> : null}
          <p className="pt-1 text-[11px] text-muted-foreground">Viewing these details is recorded in the audit log.</p>
        </div>
        <div className="space-y-1.5 text-sm">
          <h3 className="text-sm font-extrabold tracking-wide text-muted-foreground uppercase">Partner</h3>
          <Row label="Name" value={`${w.partner.displayName ?? "—"} (${w.partner.type === "DOCTOR" ? "Doctor" : "Clinic"})`} />
          <Row label="Mobile" value={w.partner.phone} />
          <Row label="Account status" value={w.partner.status} />
          <Row label="Balance now" value={formatPaise(w.partnerTotals.balancePaise)} />
          <Row label="Earned / reversed" value={`${formatPaise(w.partnerTotals.earnedPaise)} / ${formatPaise(w.partnerTotals.reversedPaise)}`} />
        </div>
      </div>

      {w.status === "REQUESTED" || w.status === "APPROVED" ? (
        <div className="mt-5 space-y-3 border-t border-border pt-4">
          {w.partner.status !== "APPROVED" ? (
            <p className="flex items-center gap-2 text-xs font-semibold text-warning">
              <AlertTriangle className="h-4 w-4" /> This partner is {w.partner.status.toLowerCase()} — check before paying.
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
              <ActionButton size="sm" disabled={busy || utr.trim().length < 6} onClick={() => act(() => api.markPaid(w.id, utr.trim()), "Marked as paid — the partner has been emailed")}>
                Mark as paid
              </ActionButton>
            </div>
          )}
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid w-full max-w-md gap-1 text-xs font-semibold text-muted-foreground">
              Reason for not processing
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Shown to the partner" className={inputClass} />
            </label>
            <ActionButton size="sm" variant="outline" disabled={busy || reason.trim().length < 3} onClick={() => act(() => api.reject(w.id, reason.trim()), "Not processed — the amount is back in the partner's balance")}>
              Don't process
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
