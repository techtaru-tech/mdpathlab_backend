import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Download, Eye } from "lucide-react";
import { adminReceiptsApi, RECEIPT_MODE_LABEL, type PaymentHistory } from "@/lib/admin-api";

/** Where the history comes from: admin's endpoints by default; the lab portal passes its own. */
export type PatientPaymentsApi = {
  forPatient: (patientId: string, page: number) => Promise<PaymentHistory>;
  view: (r: { id: string }) => Promise<void>;
  download: (r: { id: string; receiptNumber: string }) => Promise<void>;
  bookingPath: "/admin/bookings/$orderId" | "/lab/bookings/$orderId";
};

const ADMIN_API: PatientPaymentsApi = {
  forPatient: (id, page) => adminReceiptsApi.forPatient(id, page),
  view: (r) => adminReceiptsApi.view(r),
  download: (r) => adminReceiptsApi.download(r),
  bookingPath: "/admin/bookings/$orderId",
};

/** A patient's payment history (Admin → Patients → Payments): every payment with its receipt, newest first. */
export function PatientPayments({ patientId, api = ADMIN_API }: { patientId: string; api?: PatientPaymentsApi }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PaymentHistory | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    setError("");
    api
      .forPatient(patientId, page)
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "Couldn't load the payments"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientId, page]);

  const open = (action: () => Promise<void>) => action().catch((err) => setError(err instanceof Error ? err.message : "Couldn't open the receipt"));

  if (error) return <p className="py-2 text-xs font-semibold text-destructive">{error}</p>;
  if (!data) return <p className="py-2 text-xs text-muted-foreground">Loading payments…</p>;
  if (!data.items.length) return <p className="py-2 text-xs text-muted-foreground">No payments yet.</p>;

  const pages = Math.ceil(data.total / data.limit);
  return (
    <div className="py-1">
      <p className="mb-2 text-xs font-bold text-muted-foreground uppercase">
        Payment history · {data.total} {data.total === 1 ? "payment" : "payments"} · ₹{data.totalPaid.toLocaleString("en-IN")} in all
      </p>
      <table className="w-full text-xs">
        <thead className="text-left text-muted-foreground">
          <tr>
            <th className="py-1 pr-3 font-semibold">Date</th>
            <th className="py-1 pr-3 font-semibold">Receipt no.</th>
            <th className="py-1 pr-3 font-semibold">Booking</th>
            <th className="py-1 pr-3 font-semibold">Mode</th>
            <th className="py-1 pr-3 text-right font-semibold">Amount</th>
            <th className="py-1 text-right font-semibold">Receipt</th>
          </tr>
        </thead>
        <tbody>
          {data.items.map((r) => (
            <tr key={r.id} className="border-t border-border">
              <td className="py-1.5 pr-3 whitespace-nowrap">{new Date(r.paidAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</td>
              <td className="py-1.5 pr-3 font-bold">{r.receiptNumber}</td>
              <td className="py-1.5 pr-3">
                <Link to={api.bookingPath} params={{ orderId: r.orderId }} className="font-semibold text-primary hover:underline">
                  {r.order.orderNumber}
                </Link>
                {r.order.status === "CANCELLED" ? <span className="ml-1 text-destructive">(cancelled)</span> : null}
              </td>
              <td className="py-1.5 pr-3">{RECEIPT_MODE_LABEL[r.mode]}</td>
              <td className="py-1.5 pr-3 text-right font-bold">₹{r.amount.toLocaleString("en-IN")}</td>
              <td className="py-1.5 text-right whitespace-nowrap">
                <button onClick={() => open(() => api.view(r))} className="mr-2 inline-flex items-center gap-1 font-bold text-primary hover:underline">
                  <Eye className="h-3.5 w-3.5" /> View
                </button>
                <button onClick={() => open(() => api.download(r))} className="inline-flex items-center gap-1 font-bold text-primary hover:underline">
                  <Download className="h-3.5 w-3.5" /> PDF
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {pages > 1 ? (
        <div className="mt-2 flex items-center gap-3 text-xs">
          <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="font-bold text-primary disabled:opacity-40">
            ← Newer
          </button>
          <span className="text-muted-foreground">
            Page {page} of {pages}
          </span>
          <button disabled={page >= pages} onClick={() => setPage(page + 1)} className="font-bold text-primary disabled:opacity-40">
            Older →
          </button>
        </div>
      ) : null}
    </div>
  );
}
