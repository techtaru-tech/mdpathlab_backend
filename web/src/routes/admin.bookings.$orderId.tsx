import { OrderTubesList } from "@/components/OrderTubesList";
import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Ban,
  CalendarCheck,
  Camera,
  CreditCard,
  FileText,
  Pencil,
  FlaskConical,
  History,
  MapPin,
  Package,
  Percent,
  Truck,
  Upload,
  User,
} from "lucide-react";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { ActionButton } from "@/components/ui-kit/ActionButton";
import { EditBookingDialog } from "@/components/admin/booking/EditBookingDialog";
import { OrderReceipts } from "@/components/admin/OrderReceipts";
import {
  AdminApiError,
  adminOrdersApi,
  adminReportsApi,
  adminResultsApi,
  type AdminLabResultRow,
  type AdminOrder,
  type AdminOrderStatus,
} from "@/lib/admin-api";
import { apiFileUrl } from "@/lib/api";
import { isCancellableStatus } from "@/lib/orderStatus";

export const Route = createFileRoute("/admin/bookings/$orderId")({
  head: () => ({ meta: [{ title: "Booking Detail — MD Path Lab Admin" }, { name: "robots", content: "noindex" }] }),
  component: AdminBookingDetailPage,
});

// Mirrors admin.bookings.tsx's own status label/tone maps — kept as a local copy rather than an
// import so this page doesn't need to reach into that file's internals for two small consts.
const statusTone: Record<AdminOrderStatus, "warning" | "success" | "primary" | "secondary" | "danger"> = {
  PENDING_PAYMENT: "warning",
  CONFIRMED: "success",
  PHLEBOTOMIST_ASSIGNED: "primary",
  SAMPLE_COLLECTED: "secondary",
  IN_LAB: "secondary",
  REPORT_READY: "success",
  CANCELLED: "danger",
};

const statusLabel: Record<AdminOrderStatus, string> = {
  PENDING_PAYMENT: "Awaiting payment",
  CONFIRMED: "Confirmed",
  PHLEBOTOMIST_ASSIGNED: "Phlebotomist assigned",
  SAMPLE_COLLECTED: "Sample collected",
  IN_LAB: "In lab",
  REPORT_READY: "Report ready",
  CANCELLED: "Cancelled",
};

function SectionCard({ title, icon: Icon, children }: { title: string; icon: typeof User; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="flex items-center gap-2 text-sm font-extrabold">
        <Icon className="h-4 w-4 shrink-0 text-primary" />
        {title}
      </div>
      <div className="mt-4">{children}</div>
    </div>
  );
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-[11px] font-bold tracking-wide text-muted-foreground uppercase">{label}</p>
      <p className="mt-0.5 text-sm font-semibold">{value ?? "—"}</p>
    </div>
  );
}

// Same rule as the API (AdminBookingsService): a booking can be changed until the sample is collected.
const EDITABLE_STATUSES: AdminOrderStatus[] = ["PENDING_PAYMENT", "CONFIRMED", "PHLEBOTOMIST_ASSIGNED"];

function formatDate(value: string | null) {
  if (!value) return null;
  return new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
}

function AdminBookingDetailPage() {
  const { orderId } = Route.useParams();
  const [order, setOrder] = useState<AdminOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [savingReport, setSavingReport] = useState(false);
  // Name for the next uploaded report (required once the booking has one).
  const [reportTitle, setReportTitle] = useState("");
  const [actionError, setActionError] = useState("");
  const [showCancelForm, setShowCancelForm] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState("");
  const [labResults, setLabResults] = useState<AdminLabResultRow[]>([]);
  const [editing, setEditing] = useState(false);
  const [editNotice, setEditNotice] = useState("");
  const [openPhoto, setOpenPhoto] = useState<string | null>(null);

  function load() {
    setLoading(true);
    setError("");
    adminOrdersApi
      .get(orderId)
      .then(setOrder)
      .catch((err) => setError(err instanceof AdminApiError ? err.message : "Couldn't load this booking"))
      .finally(() => setLoading(false));
  }

  useEffect(load, [orderId]);

  useEffect(() => {
    adminResultsApi.list(orderId).then(setLabResults).catch(() => setLabResults([]));
  }, [orderId]);

  async function handleGenerateReport() {
    if (!order) return;
    setSavingReport(true);
    setActionError("");
    try {
      const report = await adminReportsApi.generate(order.id);
      setOrder((prev) => (prev ? { ...prev, reports: [...prev.reports, report] } : prev));
    } catch (err) {
      setActionError(err instanceof AdminApiError ? err.message : "Couldn't generate report");
    } finally {
      setSavingReport(false);
    }
  }

  async function handleUploadReport(file: File) {
    if (!order) return;
    // A booking's second report needs a name (same rule as the lab), so the patient can tell them apart.
    if (order.reports.length > 0 && reportTitle.trim().length < 2) {
      setActionError("This booking already has a report — enter a name for this one (e.g. Vitamin D report) before uploading");
      return;
    }
    setSavingReport(true);
    setActionError("");
    try {
      const report = await adminReportsApi.upload(order.id, file, reportTitle);
      setReportTitle("");
      setOrder((prev) => (prev ? { ...prev, reports: [...prev.reports, report] } : prev));
    } catch (err) {
      setActionError(err instanceof AdminApiError ? err.message : "Couldn't upload report");
    } finally {
      setSavingReport(false);
    }
  }

  async function handleApproveReport(reportId: string) {
    if (!order) return;
    setSavingReport(true);
    setActionError("");
    try {
      await adminReportsApi.approve(reportId);
      load();
    } catch (err) {
      setActionError(err instanceof AdminApiError ? err.message : "Couldn't approve report");
    } finally {
      setSavingReport(false);
    }
  }

  async function handleWithdrawReport(reportId: string) {
    const reason = window.prompt("Why is this report being withdrawn? The patient will be told it had an error and a corrected report will follow. They will no longer be able to open it.");
    if (reason === null) return;
    if (reason.trim().length < 3) {
      setActionError("Please enter a reason (at least 3 characters)");
      return;
    }
    setSavingReport(true);
    setActionError("");
    try {
      await adminReportsApi.withdraw(reportId, reason.trim());
      load();
    } catch (err) {
      setActionError(err instanceof AdminApiError ? err.message : "Couldn't withdraw the report");
    } finally {
      setSavingReport(false);
    }
  }

  async function handleCancel() {
    if (!order || !cancelReason.trim()) return;
    if (!window.confirm(`Cancel booking ${order.orderNumber}? This cannot be undone.`)) return;
    setCancelling(true);
    setCancelError("");
    try {
      await adminOrdersApi.cancel(order.id, cancelReason.trim());
      setShowCancelForm(false);
      setCancelReason("");
      load();
    } catch (err) {
      setCancelError(err instanceof AdminApiError ? err.message : "Couldn't cancel this booking");
    } finally {
      setCancelling(false);
    }
  }

  return (
    <AdminLayout activePath="/admin/bookings">
      <Link to="/admin/bookings" className="flex items-center gap-1.5 text-sm font-bold text-primary hover:underline">
        <ArrowLeft className="h-4 w-4" /> Back to bookings
      </Link>

      {loading ? (
        <div className="mt-6 space-y-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-muted" />
          ))}
        </div>
      ) : error ? (
        <div className="mt-6 rounded-2xl border border-border bg-card p-14 text-center shadow-sm">
          <p className="text-sm font-semibold text-destructive">{error}</p>
        </div>
      ) : !order ? (
        <div className="mt-6 rounded-2xl border border-border bg-card p-14 text-center shadow-sm">
          <p className="text-sm font-semibold text-muted-foreground">Booking not found.</p>
        </div>
      ) : (
        <>
          <AdminPageHeader
            title={order.orderNumber}
            description={`Booked ${formatDate(order.createdAt)}`}
            actions={
              <>
                <StatusBadge tone={statusTone[order.status]}>{statusLabel[order.status]}</StatusBadge>
                {EDITABLE_STATUSES.includes(order.status) ? (
                  <ActionButton type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
                    <Pencil className="h-4 w-4" /> Edit booking
                  </ActionButton>
                ) : null}
                {isCancellableStatus(order.status) ? (
                  <ActionButton
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowCancelForm((v) => !v)}
                    className="border-destructive/30 text-destructive hover:bg-destructive/10"
                  >
                    <Ban className="h-4 w-4" /> Cancel booking
                  </ActionButton>
                ) : null}
              </>
            }
          />

          {actionError ? (
            <p className="mt-4 rounded-xl bg-destructive/10 p-4 text-sm font-semibold text-destructive">{actionError}</p>
          ) : null}
          {editNotice ? (
            <p className="mt-4 rounded-xl bg-success/10 p-4 text-sm font-semibold text-success">Booking updated — {editNotice}</p>
          ) : null}
          {editing ? (
            <EditBookingDialog
              order={order}
              onClose={() => setEditing(false)}
              onSaved={(summary) => {
                setEditing(false);
                setEditNotice(summary);
                load();
              }}
            />
          ) : null}
          {openPhoto ? (
            <div className="fixed inset-0 z-50 grid place-items-center bg-black/80 p-4" onClick={() => setOpenPhoto(null)} role="dialog" aria-label="Sample photo">
              <img src={apiFileUrl(openPhoto)} alt="Sample photo" className="max-h-[90vh] max-w-full rounded-xl object-contain" />
            </div>
          ) : null}

          {showCancelForm && isCancellableStatus(order.status) ? (
            <div className="mt-4 rounded-2xl border border-destructive/30 bg-destructive/5 p-5">
              <p className="text-sm font-extrabold text-destructive">Cancel this booking</p>
              <p className="mt-1 text-xs text-muted-foreground">
                This will mark the booking as Cancelled and record it in the status history. This does not process a
                refund — refunds are handled separately.
              </p>
              <label className="mt-3 grid gap-1 text-xs font-semibold text-muted-foreground">
                Cancellation reason (required)
                <textarea
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="e.g. Patient asked to cancel"
                  rows={3}
                  className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground focus:outline-none"
                />
              </label>
              {cancelError ? <p className="mt-2 text-xs font-semibold text-destructive">{cancelError}</p> : null}
              <div className="mt-3 flex gap-2">
                <ActionButton
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={cancelling || !cancelReason.trim()}
                  onClick={handleCancel}
                  className="border-destructive/40 text-destructive hover:bg-destructive/10"
                >
                  {cancelling ? "Cancelling…" : "Confirm cancellation"}
                </ActionButton>
                <ActionButton
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={cancelling}
                  onClick={() => {
                    setShowCancelForm(false);
                    setCancelReason("");
                    setCancelError("");
                  }}
                >
                  Never mind
                </ActionButton>
              </div>
            </div>
          ) : null}

          <div className="mt-6 grid gap-5 lg:grid-cols-2">
            <SectionCard title="Booking Information" icon={CalendarCheck}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Order ID" value={order.id} />
                <Field label="Order number" value={order.orderNumber} />
                <Field label="Status" value={statusLabel[order.status]} />
                <Field label="Booked at" value={formatDate(order.createdAt)} />
                <Field label="Scheduled collection date" value={order.scheduledDate ? new Date(order.scheduledDate).toLocaleDateString("en-IN") : null} />
                <Field label="Slot" value={order.slot ? `${order.slot.label} (${order.slot.startTime}–${order.slot.endTime})` : null} />
              </div>
            </SectionCard>

            <SectionCard title="Patient Information" icon={User}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Name" value={order.user.name} />
                <Field label="Phone" value={order.user.phone} />
              </div>
            </SectionCard>

            <SectionCard title="Collection Information" icon={MapPin}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Collection type" value={order.collectionType === "HOME" ? "Home collection" : "Centre visit"} />
                <Field
                  label="Additional collection charge"
                  value={`₹${order.collectionFee}${order.collectionDistanceKm != null ? ` (${order.collectionDistanceKm} km from lab)` : ""}`}
                />
                <Field
                  label="Reports"
                  value={order.printedReport ? "Printed reports requested (patient agreed to pay courier / postage — lab calls them)" : "Go Green — digital only"}
                />
                {order.expectedArrivalAt ? (
                  <Field
                    label="Phlebotomist expected at"
                    value={`${new Date(order.expectedArrivalAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" })}${order.delayNotifiedAt ? ` · running late${order.delayMinutes ? ` (~${order.delayMinutes} min)` : ""}` : ""}`}
                  />
                ) : order.delayNotifiedAt ? (
                  <Field label="Phlebotomist" value="Running late (patient informed)" />
                ) : null}
                {order.collectionType === "HOME" && order.address ? (
                  <div className="sm:col-span-2">
                    <p className="text-[11px] font-bold tracking-wide text-muted-foreground uppercase">Address</p>
                    <p className="mt-0.5 text-sm font-semibold">
                      {[order.address.houseNo, order.address.line1, order.address.landmark].filter(Boolean).join(", ")}
                      <br />
                      {order.address.city}
                      {order.address.state ? `, ${order.address.state}` : ""} {order.address.pincode}
                      {order.address.phone ? ` · ${order.address.phone}` : ""}
                    </p>
                  </div>
                ) : null}
                {order.collectionType === "CENTER" ? (
                  <Field
                    label="Collection centre"
                    value={order.collectionCenter ? `${order.collectionCenter.name} — ${order.collectionCenter.address}` : null}
                  />
                ) : null}
                {order.lab ? <Field label="Lab" value={order.lab.name} /> : null}
              </div>
            </SectionCard>

            <SectionCard title="Payment Information" icon={CreditCard}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Payment method" value={order.paymentMethod} />
                <Field label="Payment status" value={order.paymentStatus} />
                <Field label="Subtotal" value={`₹${order.subtotal}`} />
                <Field label="Discount" value={order.discount ? `-₹${order.discount}` : "₹0"} />
                <Field label="Additional collection charge" value={`₹${order.collectionFee}`} />
                {order.printingCharge ? <Field label="Printing charge" value={`₹${order.printingCharge}`} /> : null}
                <Field label="Total" value={<span className="text-primary">₹{order.total}</span>} />
                {order.couponId ? (
                  <div className="flex items-center gap-1.5 sm:col-span-2">
                    <Percent className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span className="text-sm font-semibold text-muted-foreground">Coupon {order.coupon?.code ?? order.couponId}</span>
                  </div>
                ) : null}
                {order.razorpayOrderId ? <Field label="Razorpay order ID" value={order.razorpayOrderId} /> : null}
                {order.razorpayPaymentId ? <Field label="Razorpay payment ID" value={order.razorpayPaymentId} /> : null}
                {order.collectedAmount !== null ? (
                  <>
                    <Field label="Amount collected at visit" value={`₹${order.collectedAmount}`} />
                    <Field label="Collection payment mode" value={order.collectionPaymentMode ?? "—"} />
                    {order.collectedAt ? (
                      <Field label="Collected at" value={new Date(order.collectedAt).toLocaleString("en-IN")} />
                    ) : null}
                  </>
                ) : null}
              </div>

              <OrderReceipts order={order} onPaymentRecorded={load} />
            </SectionCard>

            <SectionCard title="Ordered Items" icon={Package}>
              {order.items.length === 0 ? (
                <p className="text-sm text-muted-foreground">No items on this order.</p>
              ) : (
                <div className="space-y-3">
                  {order.items.map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-3 rounded-xl bg-muted p-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold">{item.itemName}</p>
                        <p className="text-[11px] font-semibold text-muted-foreground">
                          {item.itemType}
                          {item.familyMember ? ` · for ${item.familyMember.name} (${item.familyMember.relation})` : ""}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-sm font-extrabold">₹{item.price}</p>
                        {item.mrp > item.price ? <p className="text-[11px] text-muted-foreground line-through">₹{item.mrp}</p> : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>

            <SectionCard title="Assigned Phlebotomist" icon={Truck}>
              {order.phlebotomist ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Name" value={order.phlebotomist.user.name} />
                  <Field label="Phone" value={order.phlebotomist.user.phone} />
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Not yet assigned.</p>
              )}
            </SectionCard>

            <SectionCard title="Sample Collection" icon={Camera}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Phlebotomist reached" value={formatDate(order.reachedAt ?? null)} />
                <Field label="Sample barcode" value={order.sampleBarcode} />
                <Field label="Handed over to lab" value={formatDate(order.handedOverAt ?? null)} />
                <Field label="Received at lab" value={formatDate(order.sampleReceivedAt ?? null)} />
              </div>
              <p className="mt-4 text-[11px] font-bold tracking-wide text-muted-foreground uppercase">Tubes</p>
              <OrderTubesList load={() => adminOrdersApi.tubes(order.id)} />
              <p className="mt-4 text-[11px] font-bold tracking-wide text-muted-foreground uppercase">Sample photos</p>
              {order.samplePhotos && order.samplePhotos.length > 0 ? (
                <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {order.samplePhotos.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setOpenPhoto(p.fileUrl)}
                      className="group relative aspect-square overflow-hidden rounded-lg border border-border bg-muted"
                      title={`Taken ${formatDate(p.createdAt)}`}
                    >
                      <img src={apiFileUrl(p.fileUrl)} alt="Sample photo" loading="lazy" className="h-full w-full object-cover transition-transform group-hover:scale-105" />
                      <span className="absolute inset-x-0 bottom-0 bg-black/55 px-1 py-0.5 text-[10px] font-semibold text-white">
                        {new Date(p.createdAt).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "numeric", minute: "2-digit" })}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="mt-1 text-sm text-muted-foreground">No sample photo uploaded by the phlebotomist yet.</p>
              )}
            </SectionCard>

            <SectionCard title="Order Status History" icon={History}>
              {!order.statusLogs || order.statusLogs.length === 0 ? (
                <p className="text-sm text-muted-foreground">No status history recorded.</p>
              ) : (
                <ul className="space-y-3">
                  {order.statusLogs.map((log) => (
                    <li key={log.id} className="flex items-start justify-between gap-3 border-b border-dashed border-border pb-3 last:border-0 last:pb-0">
                      <div className="min-w-0">
                        <StatusBadge tone={statusTone[log.status]}>{statusLabel[log.status]}</StatusBadge>
                        {log.note ? <p className="mt-1 text-xs text-muted-foreground">{log.note}</p> : null}
                      </div>
                      <div className="shrink-0 text-right text-xs text-muted-foreground">
                        <p>{formatDate(log.createdAt)}</p>
                        {log.changedBy ? <p className="mt-0.5">by {log.changedBy}</p> : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>

            {labResults.length > 0 ? (
              <SectionCard title="Lab Result Values" icon={FlaskConical}>
                <p className="text-xs text-muted-foreground">
                  Raw values entered by the partner lab from their dashboard — reference these while preparing the report below.
                </p>
                <div className="mt-3 space-y-1.5">
                  {labResults.map((r) => (
                    <div key={r.parameterId} className="flex items-center justify-between gap-3 rounded-lg bg-muted px-3 py-2 text-sm">
                      <span className="font-semibold">{r.name}</span>
                      {r.value ? (
                        <span className="text-right">
                          {r.value} {r.unit ?? ""}
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">Not entered yet</span>
                      )}
                    </div>
                  ))}
                </div>
              </SectionCard>
            ) : null}

            <SectionCard title="Reports" icon={FileText}>
              <div className="flex flex-wrap items-center gap-2.5">
                {order.reports.length === 0 ? <p className="text-sm text-muted-foreground">No reports uploaded yet.</p> : null}
                {order.reports.map((r) => (
                  <div key={r.id} className="flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-xs font-semibold">
                    <FileText className="h-3.5 w-3.5 shrink-0 text-primary" />
                    <a href={apiFileUrl(r.fileUrl)} target="_blank" rel="noreferrer" className="hover:underline">
                      {r.title || "Report"} · {new Date(r.createdAt).toLocaleDateString("en-IN")}
                    </a>
                    {r.uploadedBy?.endsWith(" (lab)") ? <span className="font-normal text-muted-foreground">from lab</span> : null}
                    {r.status === "APPROVED" ? (
                      <>
                        <StatusBadge tone="success">Approved</StatusBadge>
                        <button
                          type="button"
                          disabled={savingReport}
                          onClick={() => handleWithdrawReport(r.id)}
                          title="Take this report back from the patient (sent by mistake). The patient is notified."
                          className="rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] font-bold text-destructive hover:bg-destructive/20"
                        >
                          Withdraw
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={savingReport}
                        onClick={() => handleApproveReport(r.id)}
                        className="rounded-full bg-warning/15 px-2 py-0.5 text-[10px] font-bold text-warning hover:bg-warning/25"
                      >
                        Approve &amp; release
                      </button>
                    )}
                  </div>
                ))}
                <button
                  type="button"
                  disabled={savingReport || labResults.length === 0}
                  onClick={handleGenerateReport}
                  title={labResults.length === 0 ? "No lab result values entered yet for this booking" : "Auto-generate a report PDF from the lab's entered values"}
                  className="flex items-center gap-2 rounded-lg border border-primary/30 bg-primary-soft px-3 py-2 text-xs font-bold text-primary hover:bg-primary/15 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <FlaskConical className="h-3.5 w-3.5" /> {savingReport ? "Generating…" : "Generate report"}
                </button>
                <input
                  value={reportTitle}
                  onChange={(e) => setReportTitle(e.target.value.slice(0, 80))}
                  maxLength={80}
                  placeholder={order.reports.length > 0 ? "Report name * e.g. Vitamin D report" : "Report name (optional)"}
                  aria-label="Report name"
                  className={`h-9 w-60 rounded-lg border bg-muted px-3 text-xs font-semibold focus:outline-none ${
                    order.reports.length > 0 && reportTitle.trim().length < 2 ? "border-warning" : "border-border"
                  }`}
                />
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-xs font-bold text-primary hover:bg-primary-soft">
                  <Upload className="h-3.5 w-3.5" /> Upload report (PDF)
                  <input
                    type="file"
                    accept="application/pdf"
                    className="sr-only"
                    disabled={savingReport}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleUploadReport(file);
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
            </SectionCard>
          </div>
        </>
      )}
    </AdminLayout>
  );
}
