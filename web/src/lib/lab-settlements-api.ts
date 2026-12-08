// MD Path Lab ↔ partner lab settlements: MD Path Lab's fee per lab (and per test) and what each side owes.
// Admin manages every lab under /admin/lab-settlements; a lab sees its own statement at /lab/settlement.
import { adminSession, AdminApiError } from "@/lib/admin-api";
import { LabApiError, labSession } from "@/lib/lab-api";
import { handleUnauthorized } from "@/lib/unauthorized";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3001";

export type FeeType = "PERCENT" | "FLAT";
export type Fee = { type: FeeType; value: number };
export type SettlementItemType = "PARAMETER" | "PROFILE" | "PACKAGE" | "RADIOLOGY";

export type SettlementTotals = {
  /** Positive → MD Path Lab owes the lab; negative → the lab owes MD Path Lab. */
  balancePaise: number;
  bookings: number;
  testsPaise: number;
  feePaise: number;
  labEarningPaise: number;
  heldByLabPaise: number;
  paidToLabPaise: number;
  paidByLabPaise: number;
  adjustmentsPaise: number;
};

export type SettlementEntry = {
  id: string;
  type: "ORDER" | "ORDER_REVERSAL" | "PAYOUT_TO_LAB" | "PAYMENT_FROM_LAB" | "ADJUSTMENT";
  amountPaise: number;
  testsPaise: number | null;
  feePaise: number | null;
  extrasPaise: number | null;
  refundCutPaise: number | null;
  labEarningPaise: number | null;
  heldByLabPaise: number | null;
  breakdown: { name: string; priceRupees: number; feeType: FeeType; feeValue: number; feePaise: number }[] | null;
  utr: string | null;
  note: string | null;
  createdAt: string;
  order: { id: string; orderNumber: string; paymentMethod: "ONLINE" | "COD"; collectionType: "HOME" | "CENTER" } | null;
};

export type LabSettlementDetail = {
  lab: { id: string; name: string };
  startsAt: string;
  fee: Fee;
  items: { itemType: SettlementItemType; itemId: string; name: string; price: number; fee: Fee | null }[];
  totals: SettlementTotals;
  entries: SettlementEntry[];
};

export type LabSettlementOverview = {
  startsAt: string;
  labs: { id: string; name: string; status: string; fee: Fee; itemFeeCount: number; totals: SettlementTotals }[];
};

function client(realm: "admin" | "lab") {
  const session = realm === "admin" ? adminSession : labSession;
  const ApiError = realm === "admin" ? AdminApiError : LabApiError;
  return async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const token = session.getToken();
    const init: RequestInit = { ...options, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers } };
    const res = await fetch(`${API_URL}${path}`, init);
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      if (res.status === 401) handleUnauthorized(realm, init, () => session.clear());
      const message = body?.message ?? "Something went wrong — please try again";
      throw new ApiError(Array.isArray(message) ? message[0] : message, res.status);
    }
    return body as T;
  };
}

const admin = client("admin");
const lab = client("lab");
const json = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const base = "/admin/lab-settlements";

export const adminLabSettlementsApi = {
  overview: () => admin<LabSettlementOverview>(base),
  lab: (labId: string) => admin<LabSettlementDetail>(`${base}/labs/${labId}`),
  setFee: (labId: string, fee: Fee) => admin<LabSettlementDetail>(`${base}/labs/${labId}/fee`, json("PUT", fee)),
  setItemFee: (labId: string, itemType: SettlementItemType, itemId: string, fee: Fee | null) =>
    admin<LabSettlementDetail>(`${base}/labs/${labId}/items/${itemType}/${itemId}/fee`, json("PUT", fee ?? {})),
  transfer: (labId: string, input: { direction: "TO_LAB" | "FROM_LAB"; amountRupees: number; utr: string; note?: string }) =>
    admin<LabSettlementDetail>(`${base}/labs/${labId}/transfers`, json("POST", input)),
  adjust: (labId: string, amountRupees: number, reason: string) => admin<LabSettlementDetail>(`${base}/labs/${labId}/adjust`, json("POST", { amountRupees, reason })),
};

export const labSettlementApi = {
  get: () => lab<LabSettlementDetail>("/lab/settlement"),
};

export const feeLabel = (fee: Fee) => (fee.type === "PERCENT" ? `${fee.value}%` : `₹${fee.value} per test`);
