import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { CheckCircle2 } from "lucide-react";
import { ActionButton } from "@/components/ui-kit/ActionButton";
import {
  PartnerLayout,
  PartnerPortalClosed,
  usePartnerPortalEnabled,
} from "@/components/partner/PartnerLayout";
import { BookForPatient } from "@/components/booking/BookForPatient";
import {
  BOOKING_STATUS_LABELS,
  PartnerApiError,
  partnerApi,
  partnerBookingsApi,
  type PartnerBookingRow,
} from "@/lib/partner-api";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/partner/bookings")({
  head: () => ({
    meta: [{ title: "Book for a patient — MD Path Lab" }, { name: "robots", content: "noindex" }],
  }),
  component: PartnerBookingsPage,
});

const errorText = (err: unknown, fallback: string) =>
  err instanceof PartnerApiError ? err.message : fallback;
const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
const fmtDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      })
    : "—";

function PartnerBookingsPage() {
  const enabled = usePartnerPortalEnabled();
  if (enabled === false) return <PartnerPortalClosed />;
  return (
    <PartnerLayout activePath="/partner/bookings">{enabled ? <Bookings /> : null}</PartnerLayout>
  );
}

function Bookings() {
  const [approved, setApproved] = useState<boolean | null>(null);
  const [rows, setRows] = useState<PartnerBookingRow[] | null>(null);
  const [booking, setBooking] = useState(false);
  const [done, setDone] = useState<{ orderNumber: string; total: number } | null>(null);

  const load = () =>
    partnerBookingsApi
      .list()
      .then(setRows)
      .catch(() => setRows([]));

  useEffect(() => {
    partnerApi
      .me()
      .then((m) => setApproved(m.status === "APPROVED"))
      .catch(() => setApproved(false));
    load();
  }, []);

  if (approved === null) return <p className="text-sm text-muted-foreground">Loading…</p>;

  return (
    <div className="max-w-5xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Book for a patient</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Book tests for a patient who is with you. An OTP goes to the patient's mobile — they
            read it out to you, which confirms they agreed. The patient pays at sample collection
            and gets the usual confirmation on their phone.
          </p>
        </div>
        {approved && !booking ? (
          <ActionButton
            size="sm"
            variant="navy"
            onClick={() => {
              setDone(null);
              setBooking(true);
            }}
          >
            New booking
          </ActionButton>
        ) : null}
      </div>

      {!approved ? (
        <p className="rounded-xl bg-warning/10 px-4 py-3 text-sm font-semibold text-warning">
          Booking for patients opens once your account is approved.
        </p>
      ) : null}

      {done ? (
        <div className="flex items-start gap-3 rounded-2xl border border-success/30 bg-success/10 p-5">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" />
          <div>
            <p className="font-extrabold">Booking {done.orderNumber} confirmed</p>
            <p className="text-sm text-muted-foreground">
              The patient pays ₹{done.total.toLocaleString("en-IN")} at sample collection. They have
              been sent the booking details.
            </p>
          </div>
        </div>
      ) : null}

      {booking ? (
        <BookForPatient
          api={partnerBookingsApi}
          centreLabel="Visit a lab"
          loadCentres={partnerBookingsApi.centres}
          errorText={errorText}
          consentLabel="The patient asked me to book these tests for them."
          onCancel={() => setBooking(false)}
          onBooked={(r) => {
            setBooking(false);
            setDone(r);
            load();
          }}
        />
      ) : null}

      <BookingsList rows={rows} />
    </div>
  );
}

type Filter = "ALL" | "ACTIVE" | "CANCELLED";

/** Every booking linked to this partner — made by them, or by their referred patients — with its live status. */
function BookingsList({ rows }: { rows: PartnerBookingRow[] | null }) {
  const [filter, setFilter] = useState<Filter>("ALL");
  const cancelled = rows?.filter((r) => r.status === "CANCELLED").length ?? 0;
  const shown = (rows ?? []).filter((r) =>
    filter === "ALL"
      ? true
      : filter === "CANCELLED"
        ? r.status === "CANCELLED"
        : r.status !== "CANCELLED",
  );
  const chips: { key: Filter; label: string }[] = [
    { key: "ALL", label: `All (${rows?.length ?? 0})` },
    { key: "ACTIVE", label: `Active (${(rows?.length ?? 0) - cancelled})` },
    { key: "CANCELLED", label: `Cancelled (${cancelled})` },
  ];

  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-extrabold tracking-wide text-muted-foreground uppercase">
          Your bookings
        </h2>
        <div className="flex flex-wrap gap-1.5">
          {chips.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => setFilter(c.key)}
              className={cn(
                "rounded-full px-3 py-1 text-xs font-bold",
                filter === c.key
                  ? c.key === "CANCELLED"
                    ? "bg-destructive text-white"
                    : "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground",
              )}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>
      {rows === null ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {filter === "CANCELLED" ? "No cancelled bookings." : "No bookings yet."}
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {shown.map((r) => {
            const isCancelled = r.status === "CANCELLED";
            return (
              <li
                key={r.id}
                className={cn(
                  "flex flex-wrap items-start justify-between gap-3 py-3 text-sm",
                  isCancelled && "opacity-80",
                )}
              >
                <div className="min-w-0">
                  <p className="font-bold">
                    <span className={cn(isCancelled && "line-through decoration-destructive/60")}>
                      {r.orderNumber}
                    </span>{" "}
                    <span
                      className={cn(
                        "ml-1 rounded-full px-2 py-0.5 align-middle text-[10px] font-bold uppercase",
                        r.source === "BOOKED_BY_YOU"
                          ? "bg-primary-soft text-primary"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      {r.source === "BOOKED_BY_YOU" ? "Booked by you" : "Your patient"}
                    </span>
                    {r.patient ? (
                      <span className="font-semibold text-muted-foreground">
                        {" "}
                        · {r.patient.name ?? "Patient"} · {r.patient.phone}
                      </span>
                    ) : null}
                  </p>
                  {r.tests.length ? (
                    <p className="truncate text-xs text-muted-foreground">{r.tests.join(", ")}</p>
                  ) : null}
                  <p className="text-xs text-muted-foreground">
                    {r.collectionType === "HOME" ? "Home collection" : "Centre visit"} ·{" "}
                    {fmtDate(r.scheduledDate)}
                    {r.slotLabel ? ` · ${r.slotLabel}` : ""}
                  </p>
                </div>
                <div className="text-right">
                  <p
                    className={cn(
                      "font-extrabold",
                      isCancelled && "text-muted-foreground line-through",
                    )}
                  >
                    ₹{r.total.toLocaleString("en-IN")}
                  </p>
                  {isCancelled ? (
                    <>
                      <span className="mt-1 inline-block rounded-full bg-destructive/10 px-2.5 py-0.5 text-xs font-bold text-destructive">
                        Cancelled
                      </span>
                      {r.cancelledAt ? (
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          on {fmtDateTime(r.cancelledAt)}
                        </p>
                      ) : null}
                      <p className="text-[11px] text-muted-foreground">No commission</p>
                    </>
                  ) : (
                    <p
                      className={cn(
                        "text-xs font-bold",
                        r.status === "REPORT_READY" ? "text-success" : "text-primary",
                      )}
                    >
                      {BOOKING_STATUS_LABELS[r.status] ?? r.status}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        Reports go to the patient only. For your patients&apos; own bookings only the booking number
        and status are shown.
      </p>
    </div>
  );
}
