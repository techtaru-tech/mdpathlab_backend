import { OrderTubesList } from "@/components/OrderTubesList";
import { useEffect, useState } from "react";
import { OrderReceipts } from "@/components/admin/OrderReceipts";
import { labPatientPaymentsApi, labReceiptsApi } from "@/lib/lab-api";
import { PatientPayments } from "@/components/admin/PatientPayments";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Check, FileText, Upload } from "lucide-react";
import { LabLayout } from "@/components/lab/LabLayout";
import { ReactivateBookingCard } from "@/components/lab/ReactivateBookingCard";
import { ActionButton } from "@/components/ui-kit/ActionButton";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { apiFileUrl } from "@/lib/api";
import { useStoredAccount } from "@/lib/useStoredAccount";
import {
  LabApiError,
  labOrdersApi,
  labReportsApi,
  labResultsApi,
  labSession,
  type AvailablePhlebotomist,
  type LabOrder,
  type LabReport,
  type LabResultRow,
} from "@/lib/lab-api";
import { ORDER_STATUS_META, isCancellableStatus } from "@/lib/orderStatus";
import { assignmentAttention } from "@/lib/assignmentAttention";

export const Route = createFileRoute("/lab/bookings/$orderId")({
  head: () => ({ meta: [{ title: "Booking — Lab Dashboard" }, { name: "robots", content: "noindex" }] }),
  component: LabBookingDetailPage,
});

const STATUS_OPTIONS = ["CONFIRMED", "PHLEBOTOMIST_ASSIGNED", "SAMPLE_COLLECTED", "IN_LAB", "CANCELLED"] as const;

// Labs now upload the finished report PDF (Report card), so entering raw result values is hidden for now.
// Set to true to bring the "Result values" section back — the API for it is unchanged.
const SHOW_RESULT_VALUES = false;

function formatDate(iso: string | null) {
  if (!iso) return "Not scheduled";
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

// The lab uploads the final report PDF, checks it, then Approve & release sends it to the patient (booking → Report ready).
function ReportsCard({ order, onChanged }: { order: LabOrder; onChanged: (reports: LabReport[]) => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  // The report's name for the patient. Required once the booking has a report (e.g. this is a second test's report),
  // so the patient can tell them apart.
  const [title, setTitle] = useState("");
  const titleRequired = order.reports.length > 0;
  const titleMissing = titleRequired && title.trim().length < 2;
  const lab = useStoredAccount(() => labSession.getLab());
  const canUpload = order.status === "SAMPLE_COLLECTED" || order.status === "IN_LAB" || order.status === "REPORT_READY";

  async function upload(file: File) {
    if (file.type !== "application/pdf") {
      setMessage({ ok: false, text: "Please choose a PDF file" });
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setMessage({ ok: false, text: "The file is larger than 15 MB" });
      return;
    }
    if (titleMissing) {
      setMessage({ ok: false, text: "Give this report a name first (e.g. Vitamin D report)" });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      onChanged(await labReportsApi.upload(order.id, file, title));
      const named = title.trim();
      setTitle("");
      setMessage({
        ok: true,
        text: `${named ? `"${named}"` : "Report"} uploaded. Open it to check, then press Approve & release to send it to the patient.`,
      });
    } catch (err) {
      setMessage({ ok: false, text: err instanceof LabApiError ? err.message : "Couldn't upload the report" });
    } finally {
      setBusy(false);
    }
  }

  async function remove(reportId: string) {
    if (!window.confirm("Remove this report?")) return;
    setBusy(true);
    setMessage(null);
    try {
      onChanged(await labReportsApi.remove(order.id, reportId));
    } catch (err) {
      setMessage({ ok: false, text: err instanceof LabApiError ? err.message : "Couldn't remove the report" });
    } finally {
      setBusy(false);
    }
  }

  async function approve(reportId: string) {
    if (!window.confirm("Send this report to the patient now? They get an SMS, email and app notification.")) return;
    setBusy(true);
    setMessage(null);
    try {
      onChanged(await labReportsApi.approve(order.id, reportId));
      setMessage({ ok: true, text: "Report sent to the patient." });
    } catch (err) {
      setMessage({ ok: false, text: err instanceof LabApiError ? err.message : "Couldn't release the report" });
    } finally {
      setBusy(false);
    }
  }

  async function withdraw(reportId: string) {
    const reason = window.prompt("Why is this report being withdrawn? The patient will be told it had an error and a corrected report will follow. They will no longer be able to open it.");
    if (reason === null) return;
    if (reason.trim().length < 3) {
      setMessage({ ok: false, text: "Please enter a reason (at least 3 characters)" });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      onChanged(await labReportsApi.withdraw(order.id, reportId, reason.trim()));
      setMessage({ ok: true, text: "Report withdrawn — the patient has been notified. Upload the corrected report." });
    } catch (err) {
      setMessage({ ok: false, text: err instanceof LabApiError ? err.message : "Couldn't withdraw the report" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl border border-border bg-card p-6">
      <h2 className="text-sm font-extrabold tracking-wide text-muted-foreground uppercase">Report</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Upload the final report as a PDF (up to 15 MB), open it to check, then use Approve &amp; release — that sends it to the patient with an SMS, email and app notification. Please check the file before uploading — if a sent report is wrong, use Withdraw — the patient is told and can no longer open it — then upload the corrected one.
      </p>

      {order.reports.length > 0 ? (
        <ul className="mt-4 space-y-2">
          {order.reports.map((r) => {
            const mine = Boolean(lab?.email) && r.uploadedBy === `${lab?.email} (lab)`;
            return (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2 text-sm">
                <span className="flex items-center gap-2 font-semibold">
                  <FileText className="h-4 w-4 shrink-0 text-primary" />
                  {r.fileUrl ? (
                    <a href={apiFileUrl(r.fileUrl)} target="_blank" rel="noreferrer" className="hover:underline">
                      {r.title || "Report"} · {new Date(r.createdAt).toLocaleDateString("en-IN")}
                    </a>
                  ) : (
                    <span>
                      {r.title || "Report"} · {new Date(r.createdAt).toLocaleDateString("en-IN")}
                    </span>
                  )}
                  <span className="text-xs font-normal text-muted-foreground">{mine ? "uploaded by your lab" : "added by MD Path Lab"}</span>
                </span>
                <span className="flex items-center gap-2">
                  <StatusBadge tone={r.status === "APPROVED" ? "success" : "warning"}>{r.status === "APPROVED" ? "Sent to patient" : "Not sent yet"}</StatusBadge>
                  {r.status === "APPROVED" ? (
                    <button type="button" onClick={() => withdraw(r.id)} disabled={busy} className="text-xs font-bold text-destructive hover:underline">
                      Withdraw
                    </button>
                  ) : null}
                  {r.status !== "APPROVED" ? (
                    <button
                      type="button"
                      onClick={() => approve(r.id)}
                      disabled={busy}
                      className="rounded-full bg-warning/15 px-2.5 py-0.5 text-xs font-bold text-warning hover:bg-warning/25"
                    >
                      Approve &amp; release
                    </button>
                  ) : null}
                  {mine && r.status !== "APPROVED" ? (
                    <button type="button" onClick={() => remove(r.id)} disabled={busy} className="text-xs font-bold text-destructive hover:underline">
                      Remove
                    </button>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}

      {canUpload ? (
        <label className="mt-4 block text-xs font-bold text-muted-foreground">
          {titleRequired ? "Report name * — the patient sees this name" : "Report name (optional)"}
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value.slice(0, 80))}
            placeholder={titleRequired ? "e.g. Vitamin D report" : "e.g. Full body report"}
            maxLength={80}
            className="mt-1 h-10 w-full rounded-lg border border-border bg-muted px-3 text-sm font-semibold text-foreground focus:outline-none"
          />
          {titleRequired ? (
            <span className="mt-1 block font-normal">
              This booking already has a report. Name this one (e.g. the test it is for) so the patient can tell them apart.
            </span>
          ) : null}
        </label>
      ) : null}

      {canUpload ? (
        <label
          className={
            "mt-3 flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-primary/40 px-4 py-4 text-sm font-bold text-primary hover:bg-primary-soft" +
            (busy || titleMissing ? " pointer-events-none opacity-60" : "")
          }
        >
          <Upload className="h-4 w-4" />{" "}
          {busy ? "Uploading…" : titleMissing ? "Enter the report name above to upload" : order.reports.length ? "Upload another report (PDF)" : "Upload report (PDF)"}
          <input
            type="file"
            accept="application/pdf"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) upload(file);
            }}
          />
        </label>
      ) : (
        <p className="mt-4 text-xs text-muted-foreground">
          {order.status === "CANCELLED" ? "This booking is cancelled." : "You can upload the report once the sample has been collected."}
        </p>
      )}
      {message ? <p className={message.ok ? "mt-3 text-sm font-semibold text-success" : "mt-3 text-sm font-semibold text-destructive"}>{message.text}</p> : null}
    </div>
  );
}

function LabBookingDetailPage() {
  const { orderId } = Route.useParams();

  const [order, setOrder] = useState<LabOrder | null>(null);
  const [phlebotomists, setPhlebotomists] = useState<AvailablePhlebotomist[]>([]);
  const [results, setResults] = useState<LabResultRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [nextStatus, setNextStatus] = useState<string>("");
  const [phlebotomistId, setPhlebotomistId] = useState("");
  const [confirmTravel, setConfirmTravel] = useState(false);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const [resultDrafts, setResultDrafts] = useState<Record<string, { value: string; unit: string }>>({});
  const [savingParameterId, setSavingParameterId] = useState<string | null>(null);

  function load() {
    setLoading(true);
    Promise.all([labOrdersApi.get(orderId), labOrdersApi.availablePhlebotomists(orderId)])
      .then(([o, phlebos]) => {
        setOrder(o);
        setPhlebotomists(phlebos);
        setNextStatus(o.status);
        setPhlebotomistId(o.phlebotomist?.id ?? "");
      })
      .catch((err) => setError(err instanceof LabApiError ? err.message : "Couldn't load this booking"))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  useEffect(() => {
    if (SHOW_RESULT_VALUES && order && order.status !== "PENDING_PAYMENT" && order.status !== "CONFIRMED") {
      labResultsApi.list(orderId).then((rows) => {
        setResults(rows);
        setResultDrafts(Object.fromEntries(rows.map((r) => [r.parameterId, { value: r.value ?? "", unit: r.unit ?? "" }])));
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.status]);

  async function handleUpdate() {
    if (!order) return;
    if (nextStatus === "CANCELLED" && order.status !== "CANCELLED") {
      if (!note.trim()) {
        setError("Please enter a cancellation reason in the note.");
        return;
      }
      if (!window.confirm(`Cancel booking ${order.orderNumber}? This cannot be undone.`)) return;
    }
    setSaving(true);
    setError("");
    try {
      // Only send the phlebotomist when it's actually changing — re-sending the current one would
      // make a plain status update look like a new assignment.
      const changingPhlebotomist = Boolean(phlebotomistId) && phlebotomistId !== order.phlebotomist?.id;
      const updated = await labOrdersApi.updateStatus(order.id, {
        status: nextStatus,
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(changingPhlebotomist ? { phlebotomistId, ...(confirmTravel ? { confirmUnverifiedTravel: true } : {}) } : {}),
      });
      setOrder(updated);
      setNote("");
      setConfirmTravel(false);
      if (changingPhlebotomist) setPhlebotomists(await labOrdersApi.availablePhlebotomists(order.id));
    } catch (err) {
      setError(err instanceof LabApiError ? err.message : "Couldn't update this booking");
    } finally {
      setSaving(false);
    }
  }

  async function saveResult(parameterId: string) {
    const draft = resultDrafts[parameterId];
    if (!draft?.value.trim()) return;
    setSavingParameterId(parameterId);
    try {
      await labResultsApi.upsert(orderId, { parameterId, value: draft.value.trim(), ...(draft.unit.trim() ? { unit: draft.unit.trim() } : {}) });
      setResults((prev) => prev.map((r) => (r.parameterId === parameterId ? { ...r, value: draft.value, unit: draft.unit || null, enteredAt: new Date().toISOString() } : r)));
    } catch (err) {
      setError(err instanceof LabApiError ? err.message : "Couldn't save this value");
    } finally {
      setSavingParameterId(null);
    }
  }

  if (loading) {
    return (
      <LabLayout activePath="/lab/bookings">
        <p className="text-sm text-muted-foreground">Loading…</p>
      </LabLayout>
    );
  }

  if (!order) {
    return (
      <LabLayout activePath="/lab/bookings">
        <p className="text-sm font-semibold text-destructive">{error || "Booking not found"}</p>
      </LabLayout>
    );
  }

  const canEnterResults = SHOW_RESULT_VALUES && (order.status === "SAMPLE_COLLECTED" || order.status === "IN_LAB");
  const attention = assignmentAttention(order);
  // Only a phlebotomist the booking is being CHANGED to is judged — the current one isn't re-checked.
  const selectedCandidate =
    phlebotomistId && phlebotomistId !== order.phlebotomist?.id ? phlebotomists.find((p) => p.id === phlebotomistId) : undefined;

  return (
    <LabLayout activePath="/lab/bookings">
      <Link to="/lab/bookings" className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground hover:text-primary">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to bookings
      </Link>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold tracking-wide text-muted-foreground uppercase">Booking</p>
          <h1 className="text-2xl font-extrabold">{order.orderNumber}</h1>
        </div>
        <StatusBadge tone={order.status === "CANCELLED" ? "danger" : order.status === "REPORT_READY" ? "success" : "primary"}>
          {ORDER_STATUS_META[order.status].label}
        </StatusBadge>
      </div>

      {attention ? (
        <p
          className={
            "mt-4 rounded-xl px-4 py-3 text-sm font-bold " +
            (attention.tone === "danger" ? "bg-destructive/10 text-destructive" : "bg-warning/15 text-warning")
          }
        >
          {attention.label}
        </p>
      ) : null}

      {error ? <p className="mt-4 text-sm font-semibold text-destructive">{error}</p> : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.4fr_0.6fr]">
        <div className="space-y-6">
          <div className="rounded-2xl border border-border bg-card p-6">
            <h2 className="text-sm font-extrabold tracking-wide text-muted-foreground uppercase">Items</h2>
            <div className="mt-3 space-y-2">
              {order.items.map((item) => (
                <div key={item.id} className="flex items-center justify-between text-sm">
                  <span>{item.itemName}</span>
                  <span className="font-semibold">₹{item.price}</span>
                </div>
              ))}
              {order.collectionFee ? (
                <div className="flex items-center justify-between text-sm text-muted-foreground">
                  <span>Additional collection charge{order.collectionDistanceKm ? ` (${order.collectionDistanceKm} km)` : ""}</span>
                  <span className="font-semibold">₹{order.collectionFee}</span>
                </div>
              ) : null}
              {order.printingCharge ? (
                <div className="flex items-center justify-between text-sm text-muted-foreground">
                  <span>Printing charge</span>
                  <span className="font-semibold">₹{order.printingCharge}</span>
                </div>
              ) : null}
              <div className="flex items-center justify-between border-t border-dashed border-border pt-2 text-sm font-extrabold">
                <span>Total</span>
                <span>₹{order.total}</span>
              </div>
            </div>
            <p
              className={
                "mt-3 rounded-lg px-3 py-2 text-xs font-bold " + (order.printedReport ? "bg-primary/10 text-primary" : "bg-success/10 text-success")
              }
            >
              {order.printedReport
                ? "PRINTED REPORT requested — patient agreed to pay courier / postage. Call the patient to confirm the address and charges, then send the printed report."
                : "Go Green — digital report only"}
            </p>
            <OrderReceipts order={order} onPaymentRecorded={load} api={labReceiptsApi} />
            <details className="mt-4 rounded-xl border border-border p-3">
              <summary className="cursor-pointer text-sm font-bold">Patient's payment history</summary>
              <div className="mt-2 overflow-x-auto">
                <PatientPayments key={order.user.id} patientId={order.user.id} api={labPatientPaymentsApi} />
              </div>
            </details>
          </div>

          <div className="rounded-2xl border border-border bg-card p-6">
            <h2 className="text-sm font-extrabold tracking-wide text-muted-foreground uppercase">Collection details</h2>
            <p className="mt-3 text-sm">
              {order.address ? `${order.address.line1}, ${order.address.city} ${order.address.pincode}` : "Collection center visit"}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {formatDate(order.scheduledDate)} · {order.slot?.label ?? "Slot not set"}
            </p>
          </div>

          {order.handedOverAt ? (
            <div className="rounded-2xl border border-border bg-card p-6">
              <h2 className="text-sm font-extrabold tracking-wide text-muted-foreground uppercase">Sample handover</h2>
              <p className="mt-2 text-sm">
                Handed over by phlebotomist on {formatDate(order.handedOverAt)}
                {order.sampleBarcode ? ` — barcode ${order.sampleBarcode}` : ""}
              </p>
              {order.sampleReceivedAt ? (
                <p className="mt-2 flex items-center gap-1.5 text-sm font-bold text-success">
                  <Check className="h-4 w-4" /> Received at lab on {formatDate(order.sampleReceivedAt)}
                </p>
              ) : (
                <ActionButton
                  variant="primary"
                  size="sm"
                  className="mt-3"
                  disabled={savingParameterId !== null}
                  onClick={async () => {
                    try {
                      const updated = await labOrdersApi.receiveSample(order.id);
                      setOrder(updated);
                    } catch (err) {
                      setError(err instanceof LabApiError ? err.message : "Couldn't mark this sample received");
                    }
                  }}
                >
                  Mark "Sample Received"
                </ActionButton>
              )}
            </div>
          ) : null}

          {order.collectionType === "HOME" ? (
            <div className="rounded-2xl border border-border bg-card p-6">
              <h2 className="text-sm font-extrabold tracking-wide text-muted-foreground uppercase">Sample tubes</h2>
              <OrderTubesList load={() => labOrdersApi.tubes(order.id)} />
            </div>
          ) : null}

          <ReportsCard order={order} onChanged={(reports) => setOrder((o) => (o ? { ...o, reports } : o))} />

          {canEnterResults ? (
            <div className="rounded-2xl border border-border bg-card p-6">
              <h2 className="text-sm font-extrabold tracking-wide text-muted-foreground uppercase">Result values</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Enter the raw value for each parameter — MD Path Lab admin generates and approves the final report from these.
              </p>
              {results.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">No parameters found for this booking.</p>
              ) : (
                <div className="mt-4 space-y-2">
                  {results.map((r) => (
                    <div key={r.parameterId} className="grid grid-cols-[1.2fr_1fr_0.7fr_auto] items-center gap-2">
                      <span className="text-sm font-semibold">{r.name}</span>
                      <input
                        value={resultDrafts[r.parameterId]?.value ?? ""}
                        onChange={(e) => setResultDrafts((prev) => ({ ...prev, [r.parameterId]: { ...prev[r.parameterId], value: e.target.value, unit: prev[r.parameterId]?.unit ?? "" } }))}
                        placeholder="Value"
                        className="h-10 rounded-lg border border-border bg-muted px-2.5 text-sm focus:outline-none"
                      />
                      <input
                        value={resultDrafts[r.parameterId]?.unit ?? ""}
                        onChange={(e) => setResultDrafts((prev) => ({ ...prev, [r.parameterId]: { value: prev[r.parameterId]?.value ?? "", unit: e.target.value } }))}
                        placeholder="Unit"
                        className="h-10 rounded-lg border border-border bg-muted px-2.5 text-sm focus:outline-none"
                      />
                      <ActionButton
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => saveResult(r.parameterId)}
                        disabled={savingParameterId === r.parameterId || !resultDrafts[r.parameterId]?.value.trim()}
                      >
                        {r.enteredAt ? <Check className="h-3.5 w-3.5" /> : "Save"}
                      </ActionButton>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </div>

        <aside className="space-y-4">
          {order.status === "CANCELLED" && !order.handedOverAt && !order.sampleReceivedAt ? (
            <ReactivateBookingCard
              order={order}
              onReactivated={(updated) => {
                setOrder(updated);
                setNextStatus(updated.status);
                setPhlebotomistId("");
                labOrdersApi.availablePhlebotomists(updated.id).then(setPhlebotomists).catch(() => {});
              }}
            />
          ) : null}
          <div className="rounded-2xl border border-border bg-card p-6">
            <h2 className="text-sm font-extrabold tracking-wide text-muted-foreground uppercase">Update booking</h2>
            <label className="mt-3 block">
              <span className="mb-1 block text-xs font-bold text-muted-foreground uppercase">Status</span>
              <select
                value={nextStatus}
                onChange={(e) => setNextStatus(e.target.value)}
                disabled={order.status === "CANCELLED"}
                className="h-11 w-full rounded-lg border border-border bg-muted px-3 text-sm font-semibold focus:outline-none disabled:opacity-60"
              >
                {STATUS_OPTIONS.filter(
                  // "Cancelled" only while the booking can still be cancelled (before collection).
                  (s) => s !== "CANCELLED" || order.status === "CANCELLED" || isCancellableStatus(order.status),
                ).map((s) => (
                  <option key={s} value={s}>
                    {ORDER_STATUS_META[s].label}
                  </option>
                ))}
              </select>
            </label>

            {order.collectionType === "HOME" ? (
              <label className="mt-3 block">
                <span className="mb-1 block text-xs font-bold text-muted-foreground uppercase">Phlebotomist</span>
                <select
                  value={phlebotomistId}
                  onChange={(e) => {
                    setPhlebotomistId(e.target.value);
                    setConfirmTravel(false);
                  }}
                  className="h-11 w-full rounded-lg border border-border bg-muted px-3 text-sm font-semibold focus:outline-none"
                >
                  <option value="">Unassigned</option>
                  {phlebotomists.map((p) => (
                    <option key={p.id} value={p.id} disabled={!p.available && !p.needsReview && p.id !== order.phlebotomist?.id}>
                      {p.available ? "✓" : p.needsReview ? "⚠" : "✗"} {p.name ?? p.phone} ({p.employeeCode})
                      {p.available
                        ? p.plannedStart
                          ? ` — visit ~${new Date(p.plannedStart).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" })}`
                          : ""
                        : p.needsReview
                          ? " — needs review"
                          : ` — ${p.reason}`}
                    </option>
                  ))}
                </select>
                {selectedCandidate?.needsReview ? (
                  <div className="mt-2 rounded-lg bg-warning/15 p-2.5 text-xs font-semibold text-warning">
                    <p>{selectedCandidate.reason}</p>
                    <label className="mt-2 flex items-start gap-2 text-foreground">
                      <input
                        type="checkbox"
                        checked={confirmTravel}
                        onChange={(e) => setConfirmTravel(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-primary"
                      />
                      I've checked the route and this phlebotomist can reach both addresses in time.
                    </label>
                  </div>
                ) : selectedCandidate && !selectedCandidate.available ? (
                  <p className="mt-1.5 text-xs font-semibold text-destructive">{selectedCandidate.reason}</p>
                ) : selectedCandidate?.note ? (
                  <p className="mt-1.5 text-xs font-semibold text-success">✓ Available — {selectedCandidate.note}</p>
                ) : null}
              </label>
            ) : null}

            <label className="mt-3 block">
              <span className="mb-1 block text-xs font-bold text-muted-foreground uppercase">Note (optional)</span>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                className="w-full rounded-lg border border-border bg-muted p-2.5 text-sm focus:outline-none"
              />
            </label>

            <ActionButton type="button" variant="primary" size="sm" className="mt-3 w-full" onClick={handleUpdate} disabled={saving || order.status === "CANCELLED" || (Boolean(selectedCandidate?.needsReview) && !confirmTravel)}>
              {saving ? "Saving…" : "Save"}
            </ActionButton>
          </div>

          {order.statusLogs.length > 0 ? (
            <div className="rounded-2xl border border-border bg-card p-6">
              <h2 className="text-sm font-extrabold tracking-wide text-muted-foreground uppercase">History</h2>
              <div className="mt-3 space-y-2 text-xs">
                {order.statusLogs.map((log, i) => (
                  <div key={i} className="border-b border-dashed border-border pb-2 last:border-0">
                    <p className="font-semibold">{ORDER_STATUS_META[log.status as keyof typeof ORDER_STATUS_META]?.label ?? log.status}</p>
                    <p className="text-muted-foreground">{new Date(log.createdAt).toLocaleString("en-IN")}</p>
                    {log.note ? <p className="mt-0.5 text-muted-foreground">{log.note}</p> : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </aside>
      </div>
    </LabLayout>
  );
}
