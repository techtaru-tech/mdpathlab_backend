import { z } from "zod";
import { todayIstDateString } from "@/lib/ist-time";

/**
 * Dashboard KPI card → Bookings page with the same bookings the card counted. The card links with these search
 * params; the Bookings page filters its list with matchesBookingView(), so the count and the list agree.
 */
export const BOOKING_VIEWS = ["today", "unassigned", "reports", "paid"] as const;
export type BookingView = (typeof BOOKING_VIEWS)[number];

const isoDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .catch(undefined);

export const bookingsSearchSchema = z.object({
  view: z.enum(BOOKING_VIEWS).optional().catch(undefined),
  status: z.string().optional().catch(undefined),
  from: isoDay,
  to: isoDay,
});
export type BookingsSearch = z.infer<typeof bookingsSearchSchema>;

/** The India calendar day of a timestamp ("2026-12-17"). */
export function istDay(iso: string): string {
  return todayIstDateString(new Date(iso));
}

type ViewOrder = {
  status: string;
  scheduledDate?: string | null;
  createdAt: string;
  paymentStatus?: string;
  collectionType?: string;
  phlebotomist?: unknown;
  reports?: { status: string }[];
};

/**
 * Admin and lab count some cards differently (they did before this existed):
 * - unassigned: admin = confirmed with no phlebotomist; lab = any open home booking with no phlebotomist
 * - paid: admin = payment received; lab = not cancelled and not awaiting payment (the lab's "revenue")
 */
export function matchesBookingView(o: ViewOrder, s: BookingsSearch, who: "admin" | "lab"): boolean {
  if (s.status && o.status !== s.status) return false;
  if (s.from || s.to) {
    const day = istDay(o.createdAt);
    if (s.from && day < s.from) return false;
    if (s.to && day > s.to) return false;
  }
  switch (s.view) {
    case "today":
      return (
        Boolean(o.scheduledDate) &&
        istDay(o.scheduledDate!) === todayIstDateString() &&
        o.status !== "CANCELLED"
      );
    case "unassigned":
      return who === "admin"
        ? o.status === "CONFIRMED" && !o.phlebotomist
        : o.collectionType === "HOME" && !o.phlebotomist && o.status !== "CANCELLED";
    case "reports":
      return (o.reports ?? []).some((r) => r.status === "UPLOADED");
    case "paid":
      return who === "admin"
        ? o.paymentStatus === "PAID"
        : o.status !== "CANCELLED" && o.status !== "PENDING_PAYMENT";
    default:
      return true;
  }
}

const VIEW_LABEL: Record<BookingView, string> = {
  today: "Today's bookings",
  unassigned: "Pending assignment",
  reports: "Reports awaiting approval",
  paid: "Paid bookings",
};

/** "Today's bookings · Cancelled · 1 Dec – 17 Dec" — what the Bookings page is showing, or null for everything. */
export function bookingViewLabel(
  s: BookingsSearch,
  statusLabel: (status: string) => string,
): string | null {
  const parts: string[] = [];
  if (s.view) parts.push(VIEW_LABEL[s.view]);
  if (s.status) parts.push(statusLabel(s.status));
  if (s.from || s.to) {
    const fmt = (d: string) =>
      new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      });
    parts.push(
      s.from && s.to && s.from !== s.to ? `${fmt(s.from)} – ${fmt(s.to)}` : fmt((s.from ?? s.to)!),
    );
  }
  return parts.length ? parts.join(" · ") : null;
}
