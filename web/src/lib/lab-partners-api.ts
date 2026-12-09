// Lab portal → the doctors / clinics that applied to this lab: review them, set the MOU, pay their withdrawals.
// Same shapes as the admin screens (the server reuses the admin logic, limited to this lab's own partners).
import { LabApiError, labSession } from "@/lib/lab-api";
import { handleUnauthorized } from "@/lib/unauthorized";
import { saveBlob, type CommissionStatement, type PartnerMou, type PartnerStatus, type PartnerType, type WithdrawalStatus } from "@/lib/partner-api";
import type { AdminPartnerDetail, AdminPartnerRow, PartnerDecision } from "@/lib/admin-partners-api";
import type { AdminWithdrawalDetail, AdminWithdrawalRow, PartnerMous } from "@/lib/admin-payouts-api";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3001";

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = labSession.getToken();
  const init: RequestInit = {
    ...options,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers },
  };
  const res = await fetch(`${API_URL}${path}`, init);
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401) handleUnauthorized("lab", init, () => labSession.clear());
    const message = body?.message ?? "Something went wrong — please try again";
    throw new LabApiError(Array.isArray(message) ? message[0] : message, res.status);
  }
  return body as T;
}

const base = (partnerId: string) => `/lab/partners/${partnerId}`;

export const labPartnersApi = {
  list: (params: { type?: PartnerType | undefined; status?: PartnerStatus | undefined; q?: string | undefined; page?: number; pageSize?: number }) => {
    const search = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") search.set(k, String(v));
    return request<{ items: AdminPartnerRow[]; total: number; page: number; pageSize: number }>(`/lab/partners?${search.toString()}`);
  },
  summary: () => request<{ type: PartnerType; status: PartnerStatus; count: number }[]>("/lab/partners/summary"),
  get: (id: string) => request<AdminPartnerDetail>(base(id)),
  patients: (id: string) => request<import("@/components/admin/ReferredPatientsCard").ReferredPatient[]>(`${base(id)}/patients`),
  setPatientEnabled: (userId: string, enabled: boolean) =>
    request<{ enabled: boolean }>(`/lab/partners/patients/${userId}/enabled`, { method: "POST", body: JSON.stringify({ enabled }) }),
  decide: (id: string, decision: PartnerDecision, reason?: string) =>
    request<AdminPartnerDetail>(`${base(id)}/${decision}`, { method: "POST", body: JSON.stringify(reason ? { reason } : {}) }),

  // MOU — the same calls the MOU card makes on the admin side.
  mous: (partnerId: string) => request<PartnerMous>(`${base(partnerId)}/mous`),
  createMou: (partnerId: string, input: { routinePercent: number; specialPercent: number; packagePercent: number; effectiveFrom?: string; note?: string }) =>
    request<PartnerMous & { mou: PartnerMou }>(`${base(partnerId)}/mous`, { method: "POST", body: JSON.stringify(input) }),
  withdrawMou: (partnerId: string, mouId: string) => request<PartnerMous>(`${base(partnerId)}/mous/${mouId}`, { method: "DELETE" }),
  downloadMou: async (partnerId: string, m: PartnerMou) => {
    const token = labSession.getToken();
    const res = await fetch(`${API_URL}${base(partnerId)}/mous/${m.id}/pdf`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new LabApiError("Couldn't download the MOU", res.status);
    saveBlob(await res.blob(), `${m.mouNumber ?? "MOU"}.pdf`);
  },
  verifyMou: (partnerId: string, mouId: string) => request<PartnerMous>(`${base(partnerId)}/mous/${mouId}/verify`, { method: "POST" }),
  rejectMou: (partnerId: string, mouId: string, reason: string) =>
    request<PartnerMous>(`${base(partnerId)}/mous/${mouId}/reject`, { method: "POST", body: JSON.stringify({ reason }) }),
  statement: (partnerId: string, month: string) => request<CommissionStatement>(`${base(partnerId)}/statement?month=${encodeURIComponent(month)}`),

  // Withdrawals of this lab's doctors / clinics — the lab pays them.
  withdrawals: (status?: WithdrawalStatus, page = 1) =>
    request<{ items: AdminWithdrawalRow[]; total: number; page: number; pageSize: number; counts: Partial<Record<WithdrawalStatus, number>> }>(
      `/lab/partner-withdrawals?${new URLSearchParams({ ...(status ? { status } : {}), page: String(page) }).toString()}`,
    ),
  withdrawal: (id: string) => request<AdminWithdrawalDetail>(`/lab/partner-withdrawals/${id}`),
  approve: (id: string) => request<AdminWithdrawalDetail>(`/lab/partner-withdrawals/${id}/approve`, { method: "POST" }),
  reject: (id: string, reason: string) => request<AdminWithdrawalDetail>(`/lab/partner-withdrawals/${id}/reject`, { method: "POST", body: JSON.stringify({ reason }) }),
  markPaid: (id: string, utr: string) => request<AdminWithdrawalDetail>(`/lab/partner-withdrawals/${id}/paid`, { method: "POST", body: JSON.stringify({ utr }) }),
};
