// Phlebotomist commission (on the add-on tests a phlebotomist adds at the patient's door): the lab manages its own
// phlebotomists, admin manages everyone. Same routes under /lab/phlebo-commission and /admin/phlebo-commission.
import { adminSession, AdminApiError } from "@/lib/admin-api";
import { LabApiError, labSession } from "@/lib/lab-api";
import { handleUnauthorized } from "@/lib/unauthorized";
import type { WithdrawalStatus } from "@/lib/partner-api";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3001";

export type LedgerTotals = {
  earnedPaise: number;
  reversedPaise: number;
  adjustmentsPaise: number;
  pendingPaise: number;
  balancePaise: number;
  availablePaise: number;
};

export type PhleboCommissionRow = {
  id: string;
  name: string | null;
  phone: string;
  employeeCode: string;
  status: string;
  lab: { id: string; name: string } | null;
  /** null = uses the default */
  ownPercent: number | null;
  effectivePercent: number;
  totals: LedgerTotals;
};

export type PhleboCommissionOverview = {
  /** Lab portal: the lab's default (null = none, the admin default applies). Admin: the default for central phlebotomists. */
  defaultPercent: number | null;
  adminDefaultPercent: number;
  holdDays: number;
  minWithdrawalRupees: number;
  phlebotomists: PhleboCommissionRow[];
};

export type PhleboLedgerEntry = {
  id: string;
  type: "EARNING" | "REVERSAL" | "WITHDRAWAL" | "WITHDRAWAL_RETURNED" | "ADJUSTMENT";
  amountPaise: number;
  baseRupees: number | null;
  ratePercent: string | null;
  breakdown: { name: string; priceRupees: number }[] | null;
  availableAt: string;
  note: string | null;
  createdAt: string;
  order: { id: string; orderNumber: string } | null;
};

export type PhleboLedger = {
  phlebotomist: { id: string; employeeCode: string; user: { name: string | null; phone: string }; bankAccount: { accountHolderName: string; accountLast4: string; ifsc: string } | null } | null;
  totals: LedgerTotals;
  entries: PhleboLedgerEntry[];
};

type PhleboRef = { id: string; employeeCode: string; user: { name: string | null; phone: string } };

export type PhleboWithdrawalRow = {
  id: string;
  amountPaise: number;
  status: WithdrawalStatus;
  accountHolderName: string;
  accountLast4: string;
  ifsc: string;
  utr: string | null;
  createdAt: string;
  decidedAt: string | null;
  paidAt: string | null;
  phlebotomist: PhleboRef & { lab: { id: string; name: string } | null };
};

export type PhleboWithdrawalDetail = Omit<PhleboWithdrawalRow, "phlebotomist"> & {
  accountNumber: string | null;
  note: string | null;
  decidedBy: string | null;
  phlebotomist: PhleboRef & { status: string };
  totals: LedgerTotals;
};

function client(base: string, realm: "admin" | "lab") {
  const session = realm === "admin" ? adminSession : labSession;
  const ApiError = realm === "admin" ? AdminApiError : LabApiError;
  async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const token = session.getToken();
    const init: RequestInit = { ...options, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers } };
    const res = await fetch(`${API_URL}${base}${path}`, init);
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      if (res.status === 401) handleUnauthorized(realm, init, () => session.clear());
      const message = body?.message ?? "Something went wrong — please try again";
      throw new ApiError(Array.isArray(message) ? message[0] : message, res.status);
    }
    return body as T;
  }
  const json = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return {
    overview: () => request<PhleboCommissionOverview>(""),
    setDefaultRate: (ratePercent: number | null) => request<PhleboCommissionOverview>("/default-rate", json("PUT", { ratePercent })),
    setRate: (phlebotomistId: string, ratePercent: number | null) => request<PhleboCommissionOverview>(`/phlebotomists/${phlebotomistId}/rate`, json("PUT", { ratePercent })),
    ledger: (phlebotomistId: string) => request<PhleboLedger>(`/phlebotomists/${phlebotomistId}/ledger`),
    adjust: (phlebotomistId: string, amountRupees: number, reason: string) => request<PhleboLedger>(`/phlebotomists/${phlebotomistId}/adjust`, json("POST", { amountRupees, reason })),
    withdrawals: (status?: WithdrawalStatus, page = 1) =>
      request<{ items: PhleboWithdrawalRow[]; total: number; page: number; pageSize: number; counts: Partial<Record<WithdrawalStatus, number>> }>(
        `/withdrawals?${new URLSearchParams({ ...(status ? { status } : {}), page: String(page) }).toString()}`,
      ),
    withdrawal: (id: string) => request<PhleboWithdrawalDetail>(`/withdrawals/${id}`),
    approve: (id: string) => request<PhleboWithdrawalDetail>(`/withdrawals/${id}/approve`, json("POST")),
    reject: (id: string, reason: string) => request<PhleboWithdrawalDetail>(`/withdrawals/${id}/reject`, json("POST", { reason })),
    markPaid: (id: string, utr: string) => request<PhleboWithdrawalDetail>(`/withdrawals/${id}/paid`, json("POST", { utr })),
    // Admin only.
    updateSettings: (input: { holdDays?: number; minWithdrawalRupees?: number }) => request<{ holdDays: number; minWithdrawalRupees: number }>("/settings", json("PUT", input)),
  };
}

export type PhleboCommissionApi = ReturnType<typeof client>;
export const labPhleboCommissionApi = client("/lab/phlebo-commission", "lab");
export const adminPhleboCommissionApi = client("/admin/phlebo-commission", "admin");
