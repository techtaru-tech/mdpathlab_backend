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

      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <h2 className="mb-3 text-sm font-extrabold tracking-wide text-muted-foreground uppercase">
          Bookings you made
        </h2>
        {rows === null ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No bookings yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm"
              >
                <div className="min-w-0">
                  <p className="font-bold">
                    {r.orderNumber}{" "}
                    <span className="font-semibold text-muted-foreground">
                      · {r.patient.name ?? "Patient"} · {r.patient.phone}
                    </span>
                  </p>
                  <p className="truncate text-xs text-muted-foreground">{r.tests.join(", ")}</p>
                  <p className="text-xs text-muted-foreground">
                    {r.collectionType === "HOME" ? "Home collection" : "Centre visit"} ·{" "}
                    {fmtDate(r.scheduledDate)}
                    {r.slotLabel ? ` · ${r.slotLabel}` : ""}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-extrabold">₹{r.total.toLocaleString("en-IN")}</p>
                  <p
                    className={cn(
                      "text-xs font-bold",
                      r.status === "CANCELLED"
                        ? "text-destructive"
                        : r.status === "REPORT_READY"
                          ? "text-success"
                          : "text-primary",
                    )}
                  >
                    {BOOKING_STATUS_LABELS[r.status] ?? r.status}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-muted-foreground">Reports go to the patient only.</p>
      </div>
    </div>
  );
}
