import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { BookingViewBanner } from "@/components/BookingViewBanner";
import { bookingsSearchSchema, matchesBookingView } from "@/lib/bookingViews";
import { CalendarCheck, CheckCircle2, Plus, ScanLine, Search } from "lucide-react";
import { BookForPatient } from "@/components/booking/BookForPatient";
import { ActionButton } from "@/components/ui-kit/ActionButton";
import { LabLayout } from "@/components/lab/LabLayout";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { AdminPagination, usePagedList } from "@/components/admin/AdminPagination";
import {
  TableEmptyState,
  TableLoadingState,
  TableShell,
  Td,
  Th,
} from "@/components/admin/AdminTable";
import {
  LabApiError,
  labBookingsApi,
  labCatalogueApi,
  labOrdersApi,
  labOwnCentre,
  labReferrers,
  labPhlebotomistsApi,
  type LabOrder,
  type LabPhlebotomist,
} from "@/lib/lab-api";
import { ORDER_STATUS_META, isCancellableStatus } from "@/lib/orderStatus";
import { assignmentAttention } from "@/lib/assignmentAttention";

export const Route = createFileRoute("/lab/bookings/")({
  head: () => ({
    meta: [{ title: "Bookings — Lab Dashboard" }, { name: "robots", content: "noindex" }],
  }),
  validateSearch: bookingsSearchSchema,
  component: LabBookingsPage,
});

const PAGE_SIZE = 15;
const STATUS_OPTIONS = [
  "CONFIRMED",
  "PHLEBOTOMIST_ASSIGNED",
  "SAMPLE_COLLECTED",
  "IN_LAB",
  "CANCELLED",
] as const;

function formatDate(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function LabBookingsPage() {
  const [orders, setOrders] = useState<LabOrder[]>([]);
  const [phlebotomists, setPhlebotomists] = useState<LabPhlebotomist[]>([]);
  const view = Route.useSearch();
  const navigate = useNavigate({ from: "/lab/bookings/" });
  const [statusFilter, setStatusFilter] = useState(view.status ?? "");
  const [search, setSearch] = useState("");
  const [tubeLabel, setTubeLabel] = useState("");
  const [tubeError, setTubeError] = useState("");

  // A scanned tube barcode → that booking's page.
  async function findTube(e: React.FormEvent) {
    e.preventDefault();
    const label = tubeLabel.trim();
    if (!label) return;
    setTubeError("");
    try {
      const { order } = await labOrdersApi.tubeByLabel(label);
      void navigate({ to: "/lab/bookings/$orderId", params: { orderId: order.id } });
    } catch {
      setTubeError(`No booking of your lab has a tube labelled "${label}"`);
    }
  }
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<{ orderNumber: string; total: number } | null>(null);
  // Only the tests this lab offers can be booked here.
  const [offered, setOffered] = useState<Set<string> | undefined>(undefined);

  function openCreate() {
    setCreated(null);
    setCreating(true);
    labCatalogueApi
      .get()
      .then((c) => setOffered(new Set(c.selected.map((i) => `${i.itemType}:${i.itemId}`))))
      .catch(() => setOffered(undefined));
  }

  function load(status?: string) {
    setLoading(true);
    labOrdersApi
      .list(status)
      .then(setOrders)
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    load(view.status);
    labPhlebotomistsApi.list().then(setPhlebotomists);
  }, []);

  async function handleStatusChange(order: LabOrder, status: string) {
    // Cancelling is never a one-click dropdown change: ask for a reason and a confirmation first.
    let note = "";
    if (status === "CANCELLED") {
      note =
        window
          .prompt(`Cancel booking ${order.orderNumber}?\n\nCancellation reason (required):`)
          ?.trim() ?? "";
      if (!note) return;
      if (!window.confirm(`Cancel booking ${order.orderNumber}? This cannot be undone.`)) return;
    }
    setSavingId(order.id);
    setRowError(null);
    try {
      const updated = await labOrdersApi.updateStatus(
        order.id,
        note ? { status, note } : { status },
      );
      setOrders((prev) => prev.map((o) => (o.id === order.id ? updated : o)));
    } catch (err) {
      setRowError({
        id: order.id,
        message: err instanceof LabApiError ? err.message : "Couldn't update status",
      });
    } finally {
      setSavingId(null);
    }
  }

  async function handlePhlebotomistChange(order: LabOrder, phlebotomistId: string) {
    setSavingId(order.id);
    setRowError(null);
    const dto = {
      status: order.status === "CONFIRMED" ? "PHLEBOTOMIST_ASSIGNED" : order.status,
      ...(phlebotomistId ? { phlebotomistId } : {}),
    };
    try {
      let updated: LabOrder;
      try {
        updated = await labOrdersApi.updateStatus(order.id, dto);
      } catch (err) {
        // 409 = no conflict, but travel time couldn't be verified. Never auto-approved — only with
        // an explicit confirmation, which the backend records on the booking's status log.
        if (!(err instanceof LabApiError) || err.status !== 409) throw err;
        if (!window.confirm(`${err.message}\n\nAssign anyway after checking the route yourself?`))
          return;
        updated = await labOrdersApi.updateStatus(order.id, {
          ...dto,
          confirmUnverifiedTravel: true,
        });
      }
      setOrders((prev) => prev.map((o) => (o.id === order.id ? updated : o)));
    } catch (err) {
      setRowError({
        id: order.id,
        message: err instanceof LabApiError ? err.message : "Couldn't assign phlebotomist",
      });
    } finally {
      setSavingId(null);
    }
  }

  const shownOrders = useMemo(() => {
    const inView = orders.filter((o) => matchesBookingView(o, view, "lab"));
    const q = search.trim().toLowerCase();
    if (!q) return inView;
    return inView.filter((o) =>
      [
        o.orderNumber,
        o.user.phone,
        o.user.name,
        o.address?.line1,
        o.address?.city,
        o.address?.pincode,
        o.slot?.label,
        o.phlebotomist?.user.name,
        o.phlebotomist?.user.phone,
        o.paymentMethod,
        o.paymentStatus,
        ...o.items.map((i) => i.itemName),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }, [orders, view, search]);
  const { page, setPage, pageCount, paged, total } = usePagedList(
    shownOrders,
    PAGE_SIZE,
    `${search}|${statusFilter}|${view.view}|${view.from}|${view.to}`,
  );

  return (
    <LabLayout activePath="/lab/bookings">
      <AdminPageHeader
        title="Bookings"
        description={search.trim() ? `${shownOrders.length} of ${orders.length} bookings` : `${orders.length} booking${orders.length === 1 ? "" : "s"} assigned to your lab`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex h-11 items-center gap-2 rounded-xl border border-border bg-card px-3 shadow-sm">
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Order #, phone, name, address, test, phlebotomist…"
                aria-label="Search bookings"
                className="w-44 bg-transparent text-sm focus:outline-none sm:w-64"
              />
            </div>
            <form onSubmit={findTube} className="flex h-11 items-center gap-2 rounded-xl border border-border bg-card px-3 shadow-sm">
              <ScanLine className="h-4 w-4 shrink-0 text-primary" />
              <input
                value={tubeLabel}
                onChange={(e) => setTubeLabel(e.target.value)}
                placeholder="Scan tube label…"
                aria-label="Find a booking by tube label"
                className="w-36 bg-transparent text-sm focus:outline-none"
              />
            </form>
            {!creating ? (
              <ActionButton variant="navy" onClick={openCreate}>
                <Plus className="h-4 w-4" /> Create booking
              </ActionButton>
            ) : null}
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                load(e.target.value || undefined);
                void navigate({
                  search: (prev) => ({ ...prev, status: e.target.value || undefined }),
                  replace: true,
                });
              }}
              className="h-11 rounded-xl border border-border bg-card px-3 text-sm font-semibold shadow-sm focus:outline-none"
            >
              <option value="">All statuses</option>
              <option value="CONFIRMED">Confirmed</option>
              <option value="PHLEBOTOMIST_ASSIGNED">Phlebotomist assigned</option>
              <option value="SAMPLE_COLLECTED">Sample collected</option>
              <option value="IN_LAB">In lab</option>
              <option value="REPORT_READY">Report ready</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          </div>
        }
      />

      {created ? (
        <div className="mt-6 flex items-start gap-3 rounded-2xl border border-success/30 bg-success/10 p-5">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" />
          <div>
            <p className="font-extrabold">Booking {created.orderNumber} created</p>
            <p className="text-sm text-muted-foreground">
              The patient pays ₹{created.total.toLocaleString("en-IN")} at sample collection and has
              been sent the booking details. It is in the list below.
            </p>
          </div>
        </div>
      ) : null}

      {creating ? (
        <div className="mt-6">
          <h2 className="mb-1 text-lg font-extrabold">Create a booking</h2>
          <p className="mb-4 max-w-2xl text-sm text-muted-foreground">
            For a patient at your lab or on the phone. An OTP goes to the patient&apos;s mobile —
            they read it out, which confirms they agreed. The booking comes to your lab and the
            patient pays at sample collection.
          </p>
          <BookForPatient
            api={labBookingsApi}
            errorText={(err, fallback) => (err instanceof LabApiError ? err.message : fallback)}
            consentLabel="The patient asked us to book these tests for them."
            allowedItems={offered}
            centreLabel="Visit at our lab"
            loadCentres={labOwnCentre}
            loadReferrers={labReferrers}
            onCancel={() => setCreating(false)}
            onBooked={(r) => {
              setCreating(false);
              setCreated(r);
              load(statusFilter || undefined);
            }}
          />
        </div>
      ) : null}

      {tubeError ? <p className="mt-4 rounded-xl bg-destructive/10 p-3 text-sm font-semibold text-destructive">{tubeError}</p> : null}

      <BookingViewBanner
        search={view}
        count={shownOrders.length}
        statusLabel={(st) => ORDER_STATUS_META[st as LabOrder["status"]]?.label ?? st}
        onClear={() => {
          setStatusFilter("");
          load();
          void navigate({ search: {}, replace: true });
        }}
      />

      <div className="mt-6">
        <TableShell>
          <thead>
            <tr>
              <Th>Booking</Th>
              <Th>Patient</Th>
              <Th>Schedule</Th>
              <Th>Phlebotomist</Th>
              <Th align="right">Amount</Th>
              <Th>Status</Th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableLoadingState colSpan={6} />
            ) : paged.length === 0 ? (
              <TableEmptyState
                icon={CalendarCheck}
                message={orders.length ? "No bookings match." : "No bookings yet."}
                colSpan={6}
              />
            ) : (
              paged.map((o) => (
                <tr key={o.id} className="transition-colors hover:bg-muted/40">
                  <Td className="whitespace-nowrap font-semibold">
                    <Link
                      to="/lab/bookings/$orderId"
                      params={{ orderId: o.id }}
                      className="text-primary hover:underline"
                    >
                      {o.orderNumber}
                    </Link>
                  </Td>
                  <Td className="whitespace-nowrap">
                    <p>{o.user.name ?? "—"}</p>
                    <p className="text-xs text-muted-foreground">{o.user.phone}</p>
                  </Td>
                  <Td className="whitespace-nowrap text-muted-foreground">
                    {formatDate(o.scheduledDate)} · {o.slot?.label ?? "—"}
                  </Td>
                  <Td className="whitespace-nowrap">
                    {o.collectionType === "HOME" ? (
                      <select
                        value={o.phlebotomist?.id ?? ""}
                        onChange={(e) => handlePhlebotomistChange(o, e.target.value)}
                        disabled={
                          savingId === o.id ||
                          (o.status !== "CONFIRMED" && o.status !== "PHLEBOTOMIST_ASSIGNED")
                        }
                        title={
                          o.status !== "CONFIRMED" && o.status !== "PHLEBOTOMIST_ASSIGNED"
                            ? "The phlebotomist can only be changed before the sample is collected"
                            : undefined
                        }
                        className="h-9 rounded-lg border border-border bg-muted px-2 text-xs font-semibold focus:outline-none disabled:opacity-60"
                      >
                        <option value="">Unassigned</option>
                        {phlebotomists.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.user.name ?? p.user.phone}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-xs text-muted-foreground">Center visit</span>
                    )}
                    {(() => {
                      const attention = assignmentAttention(o);
                      return attention ? (
                        <p
                          className={
                            "mt-1 max-w-56 truncate text-[11px] font-bold " +
                            (attention.tone === "danger" ? "text-destructive" : "text-warning")
                          }
                          title={attention.label}
                        >
                          {attention.label}
                        </p>
                      ) : null;
                    })()}
                  </Td>
                  <Td align="right" className="font-semibold">
                    ₹{o.total}
                  </Td>
                  <Td>
                    <select
                      value={o.status}
                      onChange={(e) => handleStatusChange(o, e.target.value)}
                      disabled={
                        savingId === o.id || o.status === "CANCELLED" || o.status === "REPORT_READY"
                      }
                      className="h-9 rounded-lg border border-border bg-muted px-2 text-xs font-semibold focus:outline-none disabled:opacity-60"
                    >
                      {o.status === "PENDING_PAYMENT" || o.status === "REPORT_READY" ? (
                        <option value={o.status}>{ORDER_STATUS_META[o.status].label}</option>
                      ) : null}
                      {STATUS_OPTIONS.filter(
                        // "Cancelled" only while the booking can still be cancelled (before collection).
                        (s) =>
                          s !== "CANCELLED" ||
                          o.status === "CANCELLED" ||
                          isCancellableStatus(o.status),
                      ).map((s) => (
                        <option key={s} value={s}>
                          {ORDER_STATUS_META[s].label}
                        </option>
                      ))}
                    </select>
                    {rowError?.id === o.id ? (
                      <p className="mt-1 text-[11px] font-semibold text-destructive">
                        {rowError.message}
                      </p>
                    ) : null}
                  </Td>
                </tr>
              ))
            )}
          </tbody>
        </TableShell>
      </div>

      {!loading ? (
        <AdminPagination
          page={page}
          pageCount={pageCount}
          pageSize={PAGE_SIZE}
          total={total}
          onPageChange={setPage}
        />
      ) : null}
    </LabLayout>
  );
}
