import { Filter, X } from "lucide-react";
import { bookingViewLabel, type BookingsSearch } from "@/lib/bookingViews";

/** Shown on Bookings when it was opened from a dashboard card: what is being shown, and a way back to everything. */
export function BookingViewBanner({
  search,
  count,
  statusLabel,
  onClear,
}: {
  search: BookingsSearch;
  count: number;
  statusLabel: (status: string) => string;
  onClear: () => void;
}) {
  const label = bookingViewLabel(search, statusLabel);
  if (!label) return null;
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary-soft px-4 py-3">
      <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <Filter className="h-4 w-4 shrink-0 text-primary" />
        Showing: <span className="font-extrabold text-primary">{label}</span>
        <span className="text-muted-foreground">({count})</span>
      </p>
      <button
        type="button"
        onClick={onClear}
        className="flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-bold text-foreground hover:bg-muted"
      >
        <X className="h-3.5 w-3.5" /> Show all bookings
      </button>
    </div>
  );
}
