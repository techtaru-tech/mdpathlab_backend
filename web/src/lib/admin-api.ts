import type { PhlebotomistRatings } from "@/components/admin/PhlebotomistRatings";
import { handleUnauthorized } from "@/lib/unauthorized";
import type { CareersManagerApi, JobApplication, ManagedJobOpening } from "@/lib/api";
const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3001";

export class AdminApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function adminAuthed(options?: RequestInit): RequestInit {
  const token = adminSession.getToken();
  return { ...options, headers: { ...options?.headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) } };
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...options?.headers },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
  if (res.status === 401) handleUnauthorized("admin", options, () => adminSession.clear());
    const message = body?.message ?? "Something went wrong — please try again";
    throw new AdminApiError(Array.isArray(message) ? message[0] : message, res.status);
  }
  return body as T;
}

export type AdminProfile = { id: string; email: string; name: string };

const ADMIN_TOKEN_KEY = "mdpathlabs_admin_token";
const ADMIN_KEY = "mdpathlabs_admin";

export const adminSession = {
  save(accessToken: string, admin: AdminProfile) {
    localStorage.setItem(ADMIN_TOKEN_KEY, accessToken);
    localStorage.setItem(ADMIN_KEY, JSON.stringify(admin));
  },
  getToken(): string | null {
    if (typeof window === "undefined") return null;
    return localStorage.getItem(ADMIN_TOKEN_KEY);
  },
  getAdmin(): AdminProfile | null {
    if (typeof window === "undefined") return null;
    const raw = localStorage.getItem(ADMIN_KEY);
    return raw ? JSON.parse(raw) : null;
  },
  clear() {
    localStorage.removeItem(ADMIN_TOKEN_KEY);
    localStorage.removeItem(ADMIN_KEY);
  },
};

/** The signed-in admin's own profile (Admin → My profile). */
export type AdminOwnProfile = { id: string; email: string; name: string; phone: string | null; createdAt: string; passwordChangedAt: string | null };
type CodeSent = { sentTo: string; expiresInSeconds: number; devCode?: string };

export const adminAuthApi = {
  login: (email: string, password: string) =>
    request<{ accessToken: string; admin: AdminProfile }>("/admin/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  profile: () => request<AdminOwnProfile>("/admin/auth/profile", adminAuthed()),
  updateProfile: (input: { name?: string; phone?: string | null }) =>
    request<AdminOwnProfile>("/admin/auth/profile", adminAuthed({ method: "PATCH", body: JSON.stringify(input) })),
  emailCode: (newEmail: string, currentPassword: string) =>
    request<CodeSent>("/admin/auth/profile/email/code", adminAuthed({ method: "POST", body: JSON.stringify({ newEmail, currentPassword }) })),
  confirmEmail: (code: string) =>
    request<{ accessToken: string; profile: AdminOwnProfile }>("/admin/auth/profile/email", adminAuthed({ method: "POST", body: JSON.stringify({ code }) })),
  passwordCode: (currentPassword: string) =>
    request<CodeSent>("/admin/auth/profile/password/code", adminAuthed({ method: "POST", body: JSON.stringify({ currentPassword }) })),
  changePassword: (code: string, newPassword: string) =>
    request<{ accessToken: string; profile: AdminOwnProfile }>("/admin/auth/profile/password", adminAuthed({ method: "POST", body: JSON.stringify({ code, newPassword }) })),
};

export type DashboardRecentOrder = {
  id: string;
  orderNumber: string;
  status: AdminOrderStatus;
  total: number;
  paymentMethod: "ONLINE" | "COD";
  createdAt: string;
  patientName: string | null;
  patientPhone: string;
};

export type DashboardSummary = {
  totalPatients: number;
  newPatientsThisWeek: number;
  totalOrders: number;
  todaysBookings: number;
  pendingAssignment: number;
  pendingReportsApproval: number;
  revenueCollected: number;
  revenueThisMonth: number;
  ordersByStatus: Record<string, number>;
  paymentMethodBreakdown: Record<string, number>;
  collectionTypeBreakdown: Record<string, number>;
  recentOrders: DashboardRecentOrder[];
  revenueTrend: { date: string; amount: number }[];
};

export type AdminAlerts = { pendingAssignment: number; pendingReportsApproval: number };

/** The dashboard's figures for one period of IST dates (from/to inclusive). */
export type DashboardReport = {
  from: string;
  to: string;
  days: number;
  /** "day": trend keys are YYYY-MM-DD; "month" (periods over 62 days): YYYY-MM. */
  bucket: "day" | "month";
  bookings: number;
  cancelled: number;
  paidBookings: number;
  revenue: number;
  averageBookingValue: number;
  newPatients: number;
  reportsReleased: number;
  ordersByStatus: Record<string, number>;
  paymentMethodBreakdown: Record<string, number>;
  collectionTypeBreakdown: Record<string, number>;
  recentOrders: DashboardRecentOrder[];
  trend: { key: string; bookings: number; revenue: number }[];
};

/** One partner lab's (franchise's) figures for a period; labId null = bookings not routed to any lab. */
export type LabPerformanceRow = {
  labId: string | null;
  name: string;
  status: string | null;
  bookings: number;
  completed: number;
  cancelled: number;
  paidBookings: number;
  revenue: number;
  due: number;
  averageBookingValue: number;
  homeVisits: number;
  reportsReleased: number;
};

export const adminDashboardApi = {
  labs: (from: string, to: string) =>
    request<{ from: string; to: string; labs: LabPerformanceRow[] }>(
      `/admin/dashboard/labs?${new URLSearchParams({ from, to }).toString()}`,
      adminAuthed(),
    ),
  summary: () => request<DashboardSummary>("/admin/dashboard/summary", adminAuthed()),
  report: (from: string, to: string) =>
    request<DashboardReport>(`/admin/dashboard/report?${new URLSearchParams({ from, to }).toString()}`, adminAuthed()),
  alerts: () => request<AdminAlerts>("/admin/dashboard/alerts", adminAuthed()),
};

export type AdminPatient = {
  id: string;
  phone: string;
  name: string | null;
  email: string | null;
  status: "ACTIVE" | "INACTIVE";
  // Set when the customer deleted their own account — it can't be edited or switched back on.
  deletedAt?: string | null;
  // Set when the same mobile number is also a phlebotomist.
  phlebotomist?: { id: string; employeeCode: string; deletedAt?: string | null } | null;
  gender: "MALE" | "FEMALE" | "OTHER" | null;
  dob: string | null;
  city: string | null;
  walletBalance: number;
  createdAt: string;
  _count: { familyMembers: number; orders: number };
};

export type CreatePatientInput = {
  phone: string;
  name?: string;
  email?: string;
  gender?: "MALE" | "FEMALE" | "OTHER";
  dob?: string;
  city?: string;
};

/** A saved address as the admin booking screens need it. */
export type AdminPatientAddress = AdminOrderAddress & { isDefault?: boolean; deletedAt?: string | null };

export type AdminPatientDetail = {
  id: string;
  phone: string;
  name: string | null;
  addresses: AdminPatientAddress[];
  familyMembers: { id: string; name: string; relation: string }[];
};

export type AdminAddressInput = {
  label?: string;
  houseNo?: string;
  line1: string;
  landmark?: string;
  city: string;
  state?: string;
  pincode: string;
  phone?: string;
};

export const adminPatientsApi = {
  get: (id: string) => request<AdminPatientDetail>(`/admin/patients/${id}`, adminAuthed()),
  addAddress: (id: string, dto: AdminAddressInput) =>
    request<AdminPatientAddress>(`/admin/patients/${id}/addresses`, adminAuthed({ method: "POST", body: JSON.stringify(dto) })),
  list: (search?: string) =>
    request<AdminPatient[]>(`/admin/patients${search ? `?search=${encodeURIComponent(search)}` : ""}`, adminAuthed()),
  create: (dto: CreatePatientInput) => request<AdminPatient>("/admin/patients", adminAuthed({ method: "POST", body: JSON.stringify(dto) })),
  updateStatus: (id: string, status: "ACTIVE" | "INACTIVE") =>
    request<AdminPatient>(`/admin/patients/${id}/status`, adminAuthed({ method: "PATCH", body: JSON.stringify({ status }) })),
  creditWallet: (id: string, amount: number, reason: string) =>
    request<{ balance: number }>(`/admin/patients/${id}/wallet/credit`, adminAuthed({ method: "POST", body: JSON.stringify({ amount, reason }) })),
  // Every field optional; an empty email / dob / city clears it.
  update: (id: string, dto: Partial<{ phone: string; name: string; email: string; gender: "MALE" | "FEMALE" | "OTHER"; dob: string; city: string }>) =>
    request<AdminPatient>(`/admin/patients/${id}`, adminAuthed({ method: "PATCH", body: JSON.stringify(dto) })),
  // Every patient as an Excel file (.xlsx).
  exportExcel: async () => {
    const token = adminSession.getToken();
    const res = await fetch(`${API_URL}/admin/patients/export`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new AdminApiError("Couldn't download the Excel file — please try again", res.status);
    const blob = await res.blob();
    const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "patients.xlsx";
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};

export type AdminOrderStatus =
  | "PENDING_PAYMENT"
  | "CONFIRMED"
  | "PHLEBOTOMIST_ASSIGNED"
  | "SAMPLE_COLLECTED"
  | "IN_LAB"
  | "REPORT_READY"
  | "CANCELLED";

export type AdminReport = {
  id: string;
  fileUrl: string;
  /** The name the patient sees, when the lab named it. */
  title?: string | null;
  status: "PENDING" | "UPLOADED" | "APPROVED";
  uploadedBy: string | null;
  approvedAt: string | null;
  createdAt: string;
};

// One row per OrderItem — the historical price/mrp/name snapshot taken at checkout, never
// re-resolved against the live catalogue. `familyMemberId` is the raw FK; the backend's
// admin-detail query doesn't currently include the nested `familyMember` relation, so the name
// isn't available here (see admin.bookings.$orderId.tsx's handling of this).
export type AdminOrderItem = {
  id: string;
  itemType: "PARAMETER" | "PROFILE" | "PACKAGE" | "RADIOLOGY";
  itemId: string;
  itemName: string;
  mrp: number;
  price: number;
  familyMemberId: string | null;
  // Detail response only: who the test is for, and the tube details the phlebotomist recorded.
  familyMember?: { name: string; relation: string } | null;
  sample?: { tubeType: string | null; quantity: string | null; label: string | null; collectedAt: string | null } | null;
};

/** A photo of the collected samples, taken by the phlebotomist in the app (signed link, valid for an hour). */
export type AdminSamplePhoto = { id: string; fileUrl: string; phlebotomistId: string | null; createdAt: string };

export type AdminOrderStatusLog = {
  id: string;
  status: AdminOrderStatus;
  note: string | null;
  changedBy: string | null;
  createdAt: string;
};

export type AdminOrderAddress = {
  id: string;
  label: string | null;
  houseNo: string | null;
  line1: string;
  landmark: string | null;
  city: string;
  state: string | null;
  pincode: string;
  phone: string | null;
};

export type AdminOrder = {
  id: string;
  orderNumber: string;
  status: AdminOrderStatus;
  paymentStatus: string;
  paymentMethod: "ONLINE" | "COD";
  collectionType: "HOME" | "CENTER";
  subtotal: number;
  discount: number;
  collectionFee: number;
  collectionDistanceKm?: number | null;
  printedReport?: boolean;
  printingCharge?: number;
  expectedArrivalAt?: string | null;
  delayNotifiedAt?: string | null;
  delayMinutes?: number | null;
  total: number;
  // Real columns on Order, but the admin detail query doesn't include the `collectionCenter`/
  // `coupon` relations (only `list()`'s address/slot/phlebotomist are resolved) — these stay as
  // raw ids until that's addressed; see this page's handling and the implementation report.
  collectionCenterId: string | null;
  couponId: string | null;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  // Pay-at-Collection payment recording (FSD §2.4) — set by the phlebotomist payment-collection
  // endpoint; null until then, and only ever applicable to paymentMethod: "COD" bookings.
  collectedAmount: number | null;
  // Tests added at the door (already in total); on a prepaid booking this is what is still owed at collection.
  addOnTotal?: number;
  collectionPaymentMode: "CASH" | "UPI" | null;
  collectedAt: string | null;
  scheduledDate: string | null;
  createdAt: string;
  user: { id: string; phone: string; name: string | null };
  items: AdminOrderItem[];
  slot: { id: string; label: string; startTime: string; endTime: string } | null;
  address: AdminOrderAddress | null;
  phlebotomist: { id: string; status: "ACTIVE" | "INACTIVE" | "ON_LEAVE"; user: { name: string | null; phone: string } } | null;
  assignmentRejectedReason: string | null;
  reports: AdminReport[];
  // Only present on the single-order detail response (GET /admin/orders/:id), not on list().
  statusLogs?: AdminOrderStatusLog[];
  collectionCenter?: { id: string; name: string; address: string } | null;
  coupon?: { code: string } | null;
  lab?: { id: string; name: string } | null;
  samplePhotos?: AdminSamplePhoto[];
  slotId?: string | null;
  addressId?: string | null;
  walletAmountUsed?: number;
  sampleBarcode?: string | null;
  reachedAt?: string | null;
  handedOverAt?: string | null;
  sampleReceivedAt?: string | null;
};

export type AdminBookingItemInput = { itemType: "PARAMETER" | "PROFILE" | "PACKAGE" | "RADIOLOGY"; itemId: string; familyMemberId?: string };

export type AdminCreateBookingInput = {
  userId: string;
  /** Optional: the doctor / clinic who referred the patient (earns commission on this booking). */
  referredByPartnerId?: string;
  collectionType: "HOME" | "CENTER";
  addressId?: string;
  collectionCenterId?: string;
  items: AdminBookingItemInput[];
  slotId: string;
  scheduledDate: string;
  couponCode?: string;
  note?: string;
};

export type AdminBookingQuote = {
  items: { itemType: string; itemId: string; name: string; mrp: number; price: number }[];
  subtotal: number;
  discount: number;
  collectionFee: number;
  feeCalculable: boolean;
  withinRange: boolean;
  total: number;
  labName: string | null;
};

export type AdminEditBookingInput = {
  scheduledDate?: string;
  slotId?: string;
  addressId?: string;
  collectionCenterId?: string;
  items?: AdminBookingItemInput[];
  note?: string;
};

export const adminOrdersApi = {
  tubes: (id: string) => request<import("@/components/OrderTubesList").OrderTubesResponse>(`/admin/orders/${id}/tubes`, adminAuthed()),
  tubeByLabel: (label: string) =>
    request<{ order: { id: string; orderNumber: string; status: string } }>(`/admin/tubes/${encodeURIComponent(label)}`, adminAuthed()),
  referrers: () => request<import("@/components/booking/ReferrerPicker").Referrer[]>("/admin/orders/referrers", adminAuthed()),
  list: (status?: string) => request<AdminOrder[]>(`/admin/orders${status ? `?status=${status}` : ""}`, adminAuthed()),
  get: (id: string) => request<AdminOrder>(`/admin/orders/${id}`, adminAuthed()),
  updateStatus: (id: string, dto: { status: AdminOrderStatus; note?: string; phlebotomistId?: string; confirmUnverifiedTravel?: boolean }) =>
    request<AdminOrder>(`/admin/orders/${id}/status`, adminAuthed({ method: "PATCH", body: JSON.stringify(dto) })),
  cancel: (id: string, reason: string) =>
    request<AdminOrder>(`/admin/orders/${id}/cancel`, adminAuthed({ method: "POST", body: JSON.stringify({ reason }) })),
  // Payment receipts (one per payment) and recording cash / UPI taken at the centre.
  receipts: (id: string) => request<AdminReceipt[]>(`/admin/orders/${id}/receipts`, adminAuthed()),
  recordPayment: (id: string, mode: "CASH" | "UPI", amount?: number) =>
    request<{ amount: number; mode: "CASH" | "UPI"; collectedAt: string; paidSoFar: number; due: number }>(
      `/admin/orders/${id}/record-payment`,
      adminAuthed({ method: "POST", body: JSON.stringify({ mode, ...(amount !== undefined ? { amount } : {}) }) }),
    ),
  quote: (dto: AdminCreateBookingInput) =>
    request<AdminBookingQuote>("/admin/orders/quote", adminAuthed({ method: "POST", body: JSON.stringify(dto) })),
  create: (dto: AdminCreateBookingInput) => request<AdminOrder>("/admin/orders", adminAuthed({ method: "POST", body: JSON.stringify(dto) })),
  edit: (id: string, dto: AdminEditBookingInput) =>
    request<AdminOrder & { editSummary: string; phlebotomistUnassigned: boolean }>(
      `/admin/orders/${id}`,
      adminAuthed({ method: "PATCH", body: JSON.stringify(dto) }),
    ),
};

export type ReceiptChannel = "EMAIL" | "SMS" | "WHATSAPP";
export type ReceiptDelivery = {
  id: string;
  channel: ReceiptChannel;
  to: string;
  status: "PENDING" | "SENT" | "FAILED" | "SKIPPED";
  error: string | null;
  sentBy: string;
  createdAt: string;
};
/** One payment received on a booking, with its own receipt number. */
export type PaymentReceipt = {
  id: string;
  receiptNumber: string;
  orderId: string;
  kind: "WALLET" | "ONLINE" | "COLLECTION" | "PART";
  mode: "WALLET" | "ONLINE" | "CASH" | "UPI";
  amount: number;
  reference: string | null;
  paidAt: string;
  order: { orderNumber: string; status: string; paymentStatus: string; collectionType: "HOME" | "CENTER" };
};
export type AdminReceipt = PaymentReceipt & { deliveries: ReceiptDelivery[] };
export type PaymentHistory = { items: PaymentReceipt[]; total: number; page: number; limit: number; totalPaid: number };

export const RECEIPT_MODE_LABEL: Record<PaymentReceipt["mode"], string> = { WALLET: "Wallet", ONLINE: "Online", CASH: "Cash", UPI: "UPI" };

async function fetchAdminPdf(path: string): Promise<Blob> {
  const token = adminSession.getToken();
  const res = await fetch(`${API_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const message = body?.message ?? "Couldn't load the PDF";
    throw new AdminApiError(Array.isArray(message) ? message[0] : message, res.status);
  }
  return res.blob();
}

export const adminReceiptsApi = {
  forPatient: (patientId: string, page = 1) => request<PaymentHistory>(`/admin/patients/${patientId}/receipts?page=${page}&limit=20`, adminAuthed()),
  send: (receiptId: string, channel: ReceiptChannel) =>
    request<ReceiptDelivery>(`/admin/receipts/${receiptId}/send`, adminAuthed({ method: "POST", body: JSON.stringify({ channel }) })),

  async download(r: Pick<PaymentReceipt, "id" | "receiptNumber">): Promise<void> {
    const url = URL.createObjectURL(await fetchAdminPdf(`/admin/receipts/${r.id}/pdf`));
    const a = document.createElement("a");
    a.href = url;
    a.download = `MDPathLab-Receipt-${r.receiptNumber}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  /** Opens the PDF in a new tab. The tab is opened before the fetch so the browser doesn't block it as a pop-up. */
  async view(r: Pick<PaymentReceipt, "id">): Promise<void> {
    const tab = window.open("", "_blank");
    try {
      const url = URL.createObjectURL(await fetchAdminPdf(`/admin/receipts/${r.id}/pdf?disposition=inline`));
      if (tab) tab.location.href = url;
      else window.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      tab?.close();
      throw err;
    }
  },

  /** Opens the browser's print dialog for the PDF, without leaving the page. */
  async print(r: Pick<PaymentReceipt, "id">): Promise<void> {
    const url = URL.createObjectURL(await fetchAdminPdf(`/admin/receipts/${r.id}/pdf?disposition=inline`));
    const frame = document.createElement("iframe");
    frame.style.position = "fixed";
    frame.style.width = "0";
    frame.style.height = "0";
    frame.style.border = "0";
    frame.src = url;
    frame.onload = () => {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
      setTimeout(() => {
        frame.remove();
        URL.revokeObjectURL(url);
      }, 60_000);
    };
    document.body.appendChild(frame);
  },
};

// Admin → Settings → Receipts. The WhatsApp access token is write-only: only hasWhatsappAccessToken comes back.
export type ReceiptSettings = {
  emailReceiptEnabled: boolean;
  smsReceiptEnabled: boolean;
  smsTemplateReady: boolean;
  whatsappReceiptEnabled: boolean;
  whatsappPhoneNumberId: string | null;
  hasWhatsappAccessToken: boolean;
  whatsappReceiptTemplate: string;
  whatsappTemplateLanguage: string;
};
export type ReceiptSettingsInput = Partial<Omit<ReceiptSettings, "hasWhatsappAccessToken" | "smsTemplateReady" | "whatsappPhoneNumberId">> & {
  whatsappPhoneNumberId?: string;
  whatsappAccessToken?: string;
};
export const adminReceiptSettingsApi = {
  get: () => request<ReceiptSettings>("/admin/settings/receipts", adminAuthed()),
  update: (dto: ReceiptSettingsInput) => request<ReceiptSettings>("/admin/settings/receipts", adminAuthed({ method: "PUT", body: JSON.stringify(dto) })),
};

export const adminReportsApi = {
  async upload(orderId: string, file: File, title?: string): Promise<AdminReport> {
    const form = new FormData();
    if (title?.trim()) form.append("title", title.trim());
    form.append("file", file);
    const token = adminSession.getToken();
    const res = await fetch(`${API_URL}/admin/orders/${orderId}/reports`, {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new AdminApiError(body?.message ?? "Upload failed", res.status);
    return body;
  },

  approve: (reportId: string) => request<AdminReport>(`/admin/reports/${reportId}/approve`, adminAuthed({ method: "POST" })),
  withdraw: (reportId: string, reason: string) =>
    request<{ withdrawn: true }>(`/admin/reports/${reportId}/withdraw`, adminAuthed({ method: "POST", body: JSON.stringify({ reason }) })),
  generate: (orderId: string) => request<AdminReport>(`/admin/orders/${orderId}/reports/generate`, adminAuthed({ method: "POST" })),
};

export type AdminLabResultRow = { parameterId: string; name: string; value: string | null; unit: string | null; enteredAt: string | null };

export const adminResultsApi = {
  list: (orderId: string) => request<AdminLabResultRow[]>(`/admin/orders/${orderId}/results`, adminAuthed()),
};

export type AdminPhlebotomist = {
  id: string;
  employeeCode: string;
  vehicleType: string | null;
  vehicleNumber: string | null;
  coverageCity: string | null;
  experienceYears: number | null;
  status: "ACTIVE" | "INACTIVE" | "ON_LEAVE";
  user: { name: string | null; phone: string };
  labId: string | null;
  lab: { id: string; name: string } | null;
  completedCollections: number;
  rating: number | null;
  ratingCount: number;
};

export const adminPhlebotomistsApi = {
  list: () => request<AdminPhlebotomist[]>("/admin/phlebotomists", adminAuthed()),
  ratings: (id: string) => request<PhlebotomistRatings>(`/admin/phlebotomists/${id}/ratings`, adminAuthed()),
  create: (dto: { phone: string; name: string; vehicleType?: string; vehicleNumber?: string; coverageCity?: string; experienceYears?: number; labId?: string }) =>
    request<AdminPhlebotomist>("/admin/phlebotomists", adminAuthed({ method: "POST", body: JSON.stringify(dto) })),
  updateStatus: (id: string, status: "ACTIVE" | "INACTIVE" | "ON_LEAVE") =>
    request<AdminPhlebotomist>(`/admin/phlebotomists/${id}`, adminAuthed({ method: "PATCH", body: JSON.stringify({ status }) })),
  // null unlinks them from any lab.
  setLab: (id: string, labId: string | null) =>
    request<AdminPhlebotomist>(`/admin/phlebotomists/${id}`, adminAuthed({ method: "PATCH", body: JSON.stringify({ labId }) })),
  update: (
    id: string,
    dto: { name?: string; phone?: string; coverageCity?: string; vehicleType?: string; vehicleNumber?: string; experienceYears?: number | null; labId?: string | null },
  ) => request<AdminPhlebotomist>(`/admin/phlebotomists/${id}`, adminAuthed({ method: "PATCH", body: JSON.stringify(dto) })),
  // Refused (400 with a message) while they still have bookings or home visits in hand.
  remove: (id: string) => request<{ deleted: true }>(`/admin/phlebotomists/${id}`, adminAuthed({ method: "DELETE" })),
  // Every phlebotomist as an Excel file (.xlsx), saved under the name the server gives it.
  exportExcel: async () => {
    const token = adminSession.getToken();
    const res = await fetch(`${API_URL}/admin/phlebotomists/export`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new AdminApiError("Couldn't download the Excel file — please try again", res.status);
    const blob = await res.blob();
    const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "phlebotomists.xlsx";
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};

export type AdminCollectionCenter = {
  id: string;
  name: string;
  address: string;
  phone: string | null;
  status: "ACTIVE" | "INACTIVE";
};

export const adminCollectionCentersApi = {
  list: () => request<AdminCollectionCenter[]>("/admin/collection-centers", adminAuthed()),
  create: (dto: { name: string; address: string; phone?: string }) =>
    request<AdminCollectionCenter>("/admin/collection-centers", adminAuthed({ method: "POST", body: JSON.stringify(dto) })),
  updateStatus: (id: string, status: "ACTIVE" | "INACTIVE") =>
    request<AdminCollectionCenter>(`/admin/collection-centers/${id}`, adminAuthed({ method: "PATCH", body: JSON.stringify({ status }) })),
};

export type AdminOffer = {
  id: string;
  title: string;
  subtitle: string | null;
  imageUrl: string;
  ctaLabel: string;
  ctaLink: string | null;
  sortOrder: number;
  status: "ACTIVE" | "INACTIVE";
  createdAt: string;
};

export type OfferInput = {
  title: string;
  subtitle?: string;
  ctaLabel?: string;
  ctaLink?: string;
  sortOrder?: number;
  status?: "ACTIVE" | "INACTIVE";
  image?: File;
};

function offerFormData(dto: OfferInput): FormData {
  const form = new FormData();
  form.append("title", dto.title);
  if (dto.subtitle) form.append("subtitle", dto.subtitle);
  if (dto.ctaLabel) form.append("ctaLabel", dto.ctaLabel);
  if (dto.ctaLink) form.append("ctaLink", dto.ctaLink);
  if (dto.sortOrder !== undefined) form.append("sortOrder", String(dto.sortOrder));
  if (dto.status) form.append("status", dto.status);
  if (dto.image) form.append("image", dto.image);
  return form;
}

async function uploadRequest<T>(path: string, method: "POST" | "PATCH", form: FormData): Promise<T> {
  const token = adminSession.getToken();
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const message = body?.message ?? "Something went wrong — please try again";
    throw new AdminApiError(Array.isArray(message) ? message[0] : message, res.status);
  }
  return body as T;
}

export const adminOffersApi = {
  list: () => request<AdminOffer[]>("/admin/offers", adminAuthed()),
  create: (dto: OfferInput & { image: File }) => uploadRequest<AdminOffer>("/admin/offers", "POST", offerFormData(dto)),
  update: (id: string, dto: OfferInput) => uploadRequest<AdminOffer>(`/admin/offers/${id}`, "PATCH", offerFormData(dto)),
  remove: (id: string) => request<{ ok: boolean }>(`/admin/offers/${id}`, adminAuthed({ method: "DELETE" })),
};

export type AdminBlogPost = {
  id: string;
  title: string;
  slug: string;
  category: string;
  excerpt: string;
  content: string;
  coverImageUrl: string;
  readTimeMinutes: number;
  status: "DRAFT" | "PUBLISHED";
  publishedAt: string | null;
  createdAt: string;
};

export type BlogPostInput = {
  title: string;
  slug?: string;
  category: string;
  excerpt: string;
  content: string;
  readTimeMinutes?: number;
  status?: "DRAFT" | "PUBLISHED";
  image?: File;
};

function blogPostFormData(dto: BlogPostInput): FormData {
  const form = new FormData();
  form.append("title", dto.title);
  if (dto.slug) form.append("slug", dto.slug);
  form.append("category", dto.category);
  form.append("excerpt", dto.excerpt);
  form.append("content", dto.content);
  if (dto.readTimeMinutes !== undefined) form.append("readTimeMinutes", String(dto.readTimeMinutes));
  if (dto.status) form.append("status", dto.status);
  if (dto.image) form.append("image", dto.image);
  return form;
}

export const adminBlogApi = {
  list: () => request<AdminBlogPost[]>("/admin/blog", adminAuthed()),
  create: (dto: BlogPostInput & { image: File }) => uploadRequest<AdminBlogPost>("/admin/blog", "POST", blogPostFormData(dto)),
  update: (id: string, dto: BlogPostInput) => uploadRequest<AdminBlogPost>(`/admin/blog/${id}`, "PATCH", blogPostFormData(dto)),
  remove: (id: string) => request<{ ok: boolean }>(`/admin/blog/${id}`, adminAuthed({ method: "DELETE" })),
};

export type AdminSiteSettings = {
  id: string;
  logoUrl: string | null;
  faviconUrl: string | null;
  bannerUrl: string | null;
  address: string | null;
  email: string | null;
  phone: string | null;
  appStoreUrl: string | null;
  playStoreUrl: string | null;
  razorpayKeyId: string | null;
  razorpayKeySecret: string | null;
  razorpayWebhookSecret: string | null;
  onlinePaymentEnabled: boolean;
  codEnabled: boolean;
  privacyPolicyContent: string | null;
  termsConditionsContent: string | null;
  aboutUsContent: string | null;
  updatedAt: string;
};

export type SiteSettingsInput = {
  address?: string;
  email?: string;
  phone?: string;
  appStoreUrl?: string;
  playStoreUrl?: string;
  privacyPolicyContent?: string;
  termsConditionsContent?: string;
  aboutUsContent?: string;
  razorpayKeyId?: string;
  razorpayKeySecret?: string;
  razorpayWebhookSecret?: string;
  onlinePaymentEnabled?: boolean;
  codEnabled?: boolean;
  logo?: File;
  favicon?: File;
  banner?: File;
};

function siteSettingsFormData(dto: SiteSettingsInput): FormData {
  const form = new FormData();
  const stringFields: (keyof SiteSettingsInput)[] = [
    "address",
    "email",
    "phone",
    "appStoreUrl",
    "playStoreUrl",
    "privacyPolicyContent",
    "termsConditionsContent",
    "aboutUsContent",
    "razorpayKeyId",
    "razorpayKeySecret",
    "razorpayWebhookSecret",
  ];
  for (const key of stringFields) {
    const value = dto[key];
    if (value !== undefined) form.append(key, value as string);
  }
  if (dto.onlinePaymentEnabled !== undefined) form.append("onlinePaymentEnabled", String(dto.onlinePaymentEnabled));
  if (dto.codEnabled !== undefined) form.append("codEnabled", String(dto.codEnabled));
  if (dto.logo) form.append("logo", dto.logo);
  if (dto.favicon) form.append("favicon", dto.favicon);
  if (dto.banner) form.append("banner", dto.banner);
  return form;
}

// Admin → Settings → Charges & reminders / Messages
export type ChargeTier = { aboveKm: number; charge: number };
export type BookingCharges = {
  // Additional collection charge rules, lowest distance first: the highest aboveKm the address is beyond applies.
  collectionChargeTiers: ChargeTier[];
  farCollectionKm: number;
  farCollectionCharge: number;
  reminderHoursBefore: number;
};
export type MessageTemplateRow = {
  key: string;
  label: string;
  when: string;
  placeholders: string[];
  defaults: { title: string; body: string; enabled: boolean };
  current: { title: string; body: string; enabled: boolean };
  customised: boolean;
};
export type SmsTemplateRow = { kind: string; text: string; envKey: string; live: boolean };

export const adminCommunicationApi = {
  charges: () => request<BookingCharges>("/admin/booking-charges", adminAuthed()),
  saveCharges: (dto: Partial<Omit<BookingCharges, "farCollectionKm" | "farCollectionCharge">>) => request<BookingCharges>("/admin/booking-charges", adminAuthed({ method: "PATCH", body: JSON.stringify(dto) })),
  templates: () => request<{ templates: MessageTemplateRow[]; sms: SmsTemplateRow[] }>("/admin/message-templates", adminAuthed()),
  // null for an event puts it back to the default text.
  saveTemplates: (templates: Record<string, { title: string; body: string; enabled: boolean } | null>) =>
    request<{ templates: MessageTemplateRow[]; sms: SmsTemplateRow[] }>("/admin/message-templates", adminAuthed({ method: "PUT", body: JSON.stringify({ templates }) })),
};

/** Admin → Settings → Website Banners. */
export const adminPageBannersApi = {
  list: () => request<Record<string, string>>("/admin/settings/page-banners", adminAuthed()),
  set: async (page: string, file: File) => {
    const form = new FormData();
    form.append("image", file);
    const token = adminSession.getToken();
    const res = await fetch(`${API_URL}/admin/settings/page-banners/${page}`, { method: "PUT", headers: token ? { Authorization: `Bearer ${token}` } : {}, body: form });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      const message = body?.message ?? "Something went wrong — please try again";
      throw new AdminApiError(Array.isArray(message) ? message[0] : message, res.status);
    }
    return body as Record<string, string>;
  },
  reset: (page: string) => request<Record<string, string>>(`/admin/settings/page-banners/${page}`, adminAuthed({ method: "DELETE" })),
};

export const adminSettingsApi = {
  get: () => request<AdminSiteSettings>("/admin/settings", adminAuthed()),
  update: (dto: SiteSettingsInput) => uploadRequest<AdminSiteSettings>("/admin/settings", "PATCH", siteSettingsFormData(dto)),
};

export type AdminSlot = {
  id: string;
  label: string;
  startTime: string;
  endTime: string;
  isActive: boolean;
  sortOrder: number;
};

export type SlotInput = {
  label: string;
  startTime: string;
  endTime: string;
  sortOrder?: number;
  isActive?: boolean;
};

export const adminSlotsApi = {
  list: () => request<AdminSlot[]>("/admin/slots", adminAuthed()),
  create: (dto: SlotInput) => request<AdminSlot>("/admin/slots", adminAuthed({ method: "POST", body: JSON.stringify(dto) })),
  update: (id: string, dto: Partial<SlotInput>) =>
    request<AdminSlot>(`/admin/slots/${id}`, adminAuthed({ method: "PATCH", body: JSON.stringify(dto) })),
  remove: (id: string) => request<{ ok: boolean }>(`/admin/slots/${id}`, adminAuthed({ method: "DELETE" })),
};

export type AdminSlotAvailability = {
  id: string;
  slotId: string;
  slotLabel: string;
  startTime: string;
  endTime: string;
  date: string;
  collectionType: "HOME" | "CENTER" | null;
  collectionCenterId: string | null;
  collectionCenterName: string | null;
  scopeLabel: string;
  fallbackNote: string | null;
  capacity: number;
  booked: number;
  remaining: number;
  available: boolean;
};

export type SlotAvailabilityInput = {
  slotId: string;
  date: string;
  collectionType?: "HOME" | "CENTER";
  collectionCenterId?: string;
  capacity: number;
};

export const adminSlotAvailabilityApi = {
  list: (filters?: { date?: string; collectionType?: "HOME" | "CENTER"; collectionCenterId?: string; slotId?: string }) => {
    const query = new URLSearchParams();
    if (filters?.date) query.set("date", filters.date);
    if (filters?.collectionType) query.set("collectionType", filters.collectionType);
    if (filters?.collectionCenterId) query.set("collectionCenterId", filters.collectionCenterId);
    if (filters?.slotId) query.set("slotId", filters.slotId);
    const qs = query.toString();
    return request<AdminSlotAvailability[]>(`/admin/slot-availability${qs ? `?${qs}` : ""}`, adminAuthed());
  },
  create: (dto: SlotAvailabilityInput) => request<AdminSlotAvailability>("/admin/slot-availability", adminAuthed({ method: "POST", body: JSON.stringify(dto) })),
  update: (id: string, capacity: number) =>
    request<AdminSlotAvailability>(`/admin/slot-availability/${id}`, adminAuthed({ method: "PATCH", body: JSON.stringify({ capacity }) })),
  remove: (id: string) => request<{ deleted: boolean }>(`/admin/slot-availability/${id}`, adminAuthed({ method: "DELETE" })),
};

// ---------- Diagnostic catalogue: Categories / Parameters / Tests (Profiles) / Packages ----------

export type AdminCategory = { id: string; name: string; slug: string; status: "ACTIVE" | "INACTIVE"; imageUrl?: string | null };

// Stored as a path under /uploads (or an absolute URL) — resolve it against the API for <img src>.
export function adminImageSrc(url?: string | null) {
  if (!url) return null;
  return /^https?:\/\//i.test(url) ? url : `${API_URL}${url}`;
}

export const adminCategoriesApi = {
  list: () => request<AdminCategory[]>("/admin/categories", adminAuthed()),
  create: (dto: { name: string; slug?: string; status?: "ACTIVE" | "INACTIVE" }) =>
    request<AdminCategory>("/admin/categories", adminAuthed({ method: "POST", body: JSON.stringify(dto) })),
  update: (id: string, dto: { name: string; slug?: string; status?: "ACTIVE" | "INACTIVE" }) =>
    request<AdminCategory>(`/admin/categories/${id}`, adminAuthed({ method: "PATCH", body: JSON.stringify(dto) })),
  uploadImage: (id: string, image: File) => {
    const form = new FormData();
    form.append("image", image);
    return uploadRequest<AdminCategory>(`/admin/categories/${id}/image`, "POST", form);
  },
  remove: (id: string) => request<{ deleted: boolean }>(`/admin/categories/${id}`, adminAuthed({ method: "DELETE" })),
};

export type CityPriceRow = { cityId: string; mrp: number; price: number };

export type AdminParameter = {
  tubes?: { tubeType: string; quantity: number }[] | undefined;
  id: string;
  name: string;
  nameRich?: string | null;
  code: string | null;
  slug: string;
  shortDescription: string | null;
  shortDescriptionRich?: string | null;
  mrp: number;
  price: number;
  sampleCollection: "HOME" | "LAB" | "BOTH";
  sampleCollectionFee: number;
  reportTimeHours: number;
  fastingRequired: boolean;
  fastingHours: number | null;
  categoryId: string | null;
  category: AdminCategory | null;
  status: "ACTIVE" | "INACTIVE";
  tag: string | null;
  displayParameterCount: number | null;
  referenceRange: string | null;
  cityPrices: CityPriceRow[];
};

export type ParameterFormDto = {
  tubes?: { tubeType: string; quantity: number }[] | undefined;
  name: string;
  code?: string | null | undefined;
  slug?: string | undefined;
  categoryId?: string | null | undefined;
  shortDescription?: string | null | undefined;
  mrp: number;
  price: number;
  sampleCollection?: "HOME" | "LAB" | "BOTH" | undefined;
  sampleCollectionFee?: number | undefined;
  reportTimeHours: number;
  fastingRequired?: boolean | undefined;
  fastingHours?: number | null | undefined;
  status?: "ACTIVE" | "INACTIVE" | undefined;
  tag?: string | null | undefined;
  displayParameterCount?: number | undefined;
  referenceRange?: string | null | undefined;
  cityPrices?: CityPriceRow[] | undefined;
};

export type CsvRowError = { row: number; errors: string[] };
export type CsvPreview = { totalRows: number; willCreate: number; willUpdate: number; invalid: number; rows: { row: number; action: string; errors: string[] }[] };
export type CsvImportResult = { created: number; updated: number; failed: number; rowErrors: CsvRowError[] };

async function downloadAuthed(path: string, filename: string) {
  const token = adminSession.getToken();
  const res = await fetch(`${API_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new AdminApiError("Couldn't download file", res.status);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

async function uploadCsv<T>(path: string, file: File): Promise<T> {
  const form = new FormData();
  form.append("file", file);
  const token = adminSession.getToken();
  const res = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new AdminApiError(body?.message ?? "CSV upload failed", res.status);
  return body as T;
}

function toQuery(params: Record<string, string | undefined>) {
  const entries = Object.entries(params).filter(([, v]) => v);
  return entries.length ? `?${new URLSearchParams(entries as [string, string][]).toString()}` : "";
}

export const adminParametersApi = {
  list: (params?: { search?: string; status?: string; categoryId?: string }) =>
    request<AdminParameter[]>(`/admin/parameters${toQuery(params ?? {})}`, adminAuthed()),
  create: (dto: ParameterFormDto) => request<AdminParameter>("/admin/parameters", adminAuthed({ method: "POST", body: JSON.stringify(dto) })),
  update: (id: string, dto: ParameterFormDto) =>
    request<AdminParameter>(`/admin/parameters/${id}`, adminAuthed({ method: "PATCH", body: JSON.stringify(dto) })),
  setStatus: (id: string, status: "ACTIVE" | "INACTIVE") =>
    request<AdminParameter>(`/admin/parameters/${id}/status`, adminAuthed({ method: "PATCH", body: JSON.stringify({ status }) })),
  remove: (id: string) => request<{ deleted: boolean }>(`/admin/parameters/${id}`, adminAuthed({ method: "DELETE" })),
  downloadTemplate: () => downloadAuthed("/admin/parameters/csv/template", "parameters-template.csv"),
  downloadExport: () => downloadAuthed("/admin/parameters/csv/export", "parameters-export.csv"),
  previewCsv: (file: File) => uploadCsv<CsvPreview>("/admin/parameters/csv/preview", file),
  importCsv: (file: File) => uploadCsv<CsvImportResult>("/admin/parameters/csv/import", file),
};

export type AdminProfileParameter = { parameterId: string; parameter: AdminParameter };

export type AdminTest = {
  tubes?: { tubeType: string; quantity: number }[] | undefined;
  id: string;
  testCode: string;
  name: string;
  nameRich?: string | null;
  slug: string;
  shortDescription: string | null;
  shortDescriptionRich?: string | null;
  sampleType: string | null;
  preparationInstructions: string | null;
  mrp: number;
  price: number;
  sampleCollection: "HOME" | "LAB" | "BOTH";
  reportTimeHours: number;
  fastingRequired: boolean;
  fastingHours: number | null;
  categoryId: string | null;
  category: AdminCategory | null;
  status: "ACTIVE" | "INACTIVE";
  tag: string | null;
  parameters: AdminProfileParameter[];
  cityPrices: CityPriceRow[];
};

export type TestFormDto = {
  tubes?: { tubeType: string; quantity: number }[] | undefined;
  testCode: string;
  name: string;
  slug?: string | undefined;
  categoryId?: string | null | undefined;
  shortDescription?: string | null | undefined;
  sampleType?: string | null | undefined;
  preparationInstructions?: string | null | undefined;
  mrp: number;
  price: number;
  sampleCollection?: "HOME" | "LAB" | "BOTH" | undefined;
  reportTimeHours: number;
  fastingRequired?: boolean | undefined;
  fastingHours?: number | null | undefined;
  status?: "ACTIVE" | "INACTIVE" | undefined;
  tag?: string | null | undefined;
  parameterIds?: string[] | undefined;
  cityPrices?: CityPriceRow[] | undefined;
};

export const adminTestsApi = {
  list: (params?: { search?: string; status?: string; categoryId?: string }) =>
    request<AdminTest[]>(`/admin/tests${toQuery(params ?? {})}`, adminAuthed()),
  create: (dto: TestFormDto) => request<AdminTest>("/admin/tests", adminAuthed({ method: "POST", body: JSON.stringify(dto) })),
  update: (id: string, dto: TestFormDto) => request<AdminTest>(`/admin/tests/${id}`, adminAuthed({ method: "PATCH", body: JSON.stringify(dto) })),
  setStatus: (id: string, status: "ACTIVE" | "INACTIVE") =>
    request<AdminTest>(`/admin/tests/${id}/status`, adminAuthed({ method: "PATCH", body: JSON.stringify({ status }) })),
  remove: (id: string) => request<{ deleted: boolean }>(`/admin/tests/${id}`, adminAuthed({ method: "DELETE" })),
  downloadTemplate: () => downloadAuthed("/admin/tests/csv/template", "tests-template.csv"),
  downloadExport: () => downloadAuthed("/admin/tests/csv/export", "tests-export.csv"),
  previewCsv: (file: File) => uploadCsv<CsvPreview>("/admin/tests/csv/preview", file),
  importCsv: (file: File) => uploadCsv<CsvImportResult>("/admin/tests/csv/import", file),
};

export type AdminRadiology = {
  id: string;
  testCode: string;
  name: string;
  slug: string;
  shortDescription: string | null;
  modality: string | null;
  preparationInstructions: string | null;
  mrp: number;
  price: number;
  reportTimeHours: number;
  fastingRequired: boolean;
  fastingHours: number | null;
  categoryId: string | null;
  category: AdminCategory | null;
  status: "ACTIVE" | "INACTIVE";
  tag: string | null;
};

export type RadiologyFormDto = {
  testCode: string;
  name: string;
  slug?: string | undefined;
  categoryId?: string | null | undefined;
  shortDescription?: string | null | undefined;
  modality?: string | null | undefined;
  preparationInstructions?: string | null | undefined;
  mrp: number;
  price: number;
  reportTimeHours: number;
  fastingRequired?: boolean | undefined;
  fastingHours?: number | null | undefined;
  status?: "ACTIVE" | "INACTIVE" | undefined;
  tag?: string | null | undefined;
};

// Deliberately simple (no CSV import/export like adminTestsApi) — matches AdminRadiologyController.
export const adminRadiologyApi = {
  list: (params?: { search?: string; status?: string; categoryId?: string }) =>
    request<AdminRadiology[]>(`/admin/radiology${toQuery(params ?? {})}`, adminAuthed()),
  create: (dto: RadiologyFormDto) => request<AdminRadiology>("/admin/radiology", adminAuthed({ method: "POST", body: JSON.stringify(dto) })),
  update: (id: string, dto: RadiologyFormDto) =>
    request<AdminRadiology>(`/admin/radiology/${id}`, adminAuthed({ method: "PATCH", body: JSON.stringify(dto) })),
  setStatus: (id: string, status: "ACTIVE" | "INACTIVE") =>
    request<AdminRadiology>(`/admin/radiology/${id}/status`, adminAuthed({ method: "PATCH", body: JSON.stringify({ status }) })),
  remove: (id: string) => request<{ deleted: boolean }>(`/admin/radiology/${id}`, adminAuthed({ method: "DELETE" })),
};

export type AdminPackageItem = { itemType: "PARAMETER" | "PROFILE"; parameter: AdminParameter | null; profile: AdminTest | null };

export type AdminPackage = {
  tubes?: { tubeType: string; quantity: number }[] | undefined;
  id: string;
  name: string;
  nameRich?: string | null;
  slug: string;
  subtitle: string | null;
  subtitleRich?: string | null;
  mrp: number;
  price: number;
  reportTimeHours: number;
  fastingRequired: boolean;
  fastingHours: number | null;
  bestFor: string | null;
  badge: string | null;
  highlights: string[];
  isFeatured: boolean;
  status: "ACTIVE" | "INACTIVE";
  displayParameterCount: number | null;
  categoryId?: string | null;
  items: AdminPackageItem[];
  cityPrices: CityPriceRow[];
};

export type PackageFormDto = {
  tubes?: { tubeType: string; quantity: number }[] | undefined;
  name: string;
  slug?: string | undefined;
  subtitle?: string | null | undefined;
  mrp: number;
  price: number;
  reportTimeHours: number;
  fastingRequired?: boolean | undefined;
  fastingHours?: number | null | undefined;
  bestFor?: string | null | undefined;
  badge?: string | null | undefined;
  highlights?: string[] | undefined;
  isFeatured?: boolean | undefined;
  status?: "ACTIVE" | "INACTIVE" | undefined;
  /** null = count automatically from the included tests. */
  displayParameterCount?: number | null | undefined;
  /** Needed for the package to show in the website's category menu (e.g. Thyroid). */
  categoryId?: string | null | undefined;
  items?: { itemType: "PARAMETER" | "PROFILE"; itemId: string }[] | undefined;
  cityPrices?: CityPriceRow[] | undefined;
};

export const adminPackagesApi = {
  list: (params?: { search?: string; status?: string; featured?: string }) =>
    request<AdminPackage[]>(`/admin/packages${toQuery(params ?? {})}`, adminAuthed()),
  create: (dto: PackageFormDto) => request<AdminPackage>("/admin/packages", adminAuthed({ method: "POST", body: JSON.stringify(dto) })),
  update: (id: string, dto: PackageFormDto) => request<AdminPackage>(`/admin/packages/${id}`, adminAuthed({ method: "PATCH", body: JSON.stringify(dto) })),
  setStatus: (id: string, status: "ACTIVE" | "INACTIVE") =>
    request<AdminPackage>(`/admin/packages/${id}/status`, adminAuthed({ method: "PATCH", body: JSON.stringify({ status }) })),
  remove: (id: string) => request<{ deleted: boolean }>(`/admin/packages/${id}`, adminAuthed({ method: "DELETE" })),
};

export type AdminContactQuery = {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  message: string;
  status: "NEW" | "CONTACTED";
  createdAt: string;
};

export const adminContactQueriesApi = {
  list: () => request<AdminContactQuery[]>("/admin/contact-queries", adminAuthed()),
  updateStatus: (id: string, status: "NEW" | "CONTACTED") =>
    request<AdminContactQuery>(`/admin/contact-queries/${id}`, adminAuthed({ method: "PATCH", body: JSON.stringify({ status }) })),
};

export type AdminFranchiseInquiry = {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  city: string;
  investmentCapacity: string;
  message: string | null;
  status: "NEW" | "CONTACTED";
  createdAt: string;
};

export const adminFranchiseInquiriesApi = {
  list: () => request<AdminFranchiseInquiry[]>("/admin/franchise-inquiries", adminAuthed()),
  updateStatus: (id: string, status: "NEW" | "CONTACTED") =>
    request<AdminFranchiseInquiry>(`/admin/franchise-inquiries/${id}`, adminAuthed({ method: "PATCH", body: JSON.stringify({ status }) })),
};

export type AdminLabCatalogueItem = { itemType: "PARAMETER" | "PROFILE" | "PACKAGE" | "RADIOLOGY"; itemId: string };

export type AdminLab = {
  id: string;
  name: string;
  ownerName: string | null;
  email: string;
  phone: string;
  servicePincodes: string[];
  status: "ACTIVE" | "INACTIVE";
  createdAt: string;
  catalogueItems: AdminLabCatalogueItem[];
  phlebotomists: { id: string }[];
  address: string | null;
  accreditationNumber: string | null;
  pathologistName: string | null;
  pathologistQualification: string | null;
  // Map pin — distance to it decides the additional collection charge.
  lat?: number | null;
  lng?: number | null;
};

export type CreateLabInput = {
  name: string;
  ownerName?: string;
  email: string;
  password: string;
  phone: string;
  servicePincodes?: string[];
  address?: string;
  accreditationNumber?: string;
  pathologistName?: string;
  pathologistQualification?: string;
  lat?: number | null;
  lng?: number | null;
};

export type UpdateLabInput = {
  name?: string;
  ownerName?: string;
  phone?: string;
  password?: string;
  servicePincodes?: string[];
  status?: "ACTIVE" | "INACTIVE";
  address?: string;
  accreditationNumber?: string;
  pathologistName?: string;
  pathologistQualification?: string;
  lat?: number | null;
  lng?: number | null;
};

export type LabDashboardRange = "7d" | "30d" | "90d" | "365d" | "all";

/** Admin → Labs → a lab: details, KPIs for the period, trend, status, top tests, team, coverage, latest bookings. */
export type LabDashboard = {
  lab: {
    id: string;
    name: string;
    ownerName: string | null;
    email: string;
    phone: string;
    address: string | null;
    status: "ACTIVE" | "INACTIVE";
    accreditationNumber: string | null;
    pathologistName: string | null;
    pathologistQualification: string | null;
    lat: number | null;
    lng: number | null;
    servicePincodes: string[];
    createdAt: string;
  };
  range: LabDashboardRange;
  from: string | null;
  kpis: {
    bookings: number;
    activeBookings: number;
    completed: number;
    cancelled: number;
    cancellationRate: number;
    bookedRevenue: number;
    paidRevenue: number;
    pendingRevenue: number;
    pendingBookings: number;
    refunded: number;
    averageOrderValue: number;
    patients: number;
    reportTurnaroundHours: number | null;
    reportsTimed: number;
    phlebotomistRating: number | null;
    ratingsCount: number;
  };
  lifetime: { bookings: number; revenue: number };
  series: { granularity: "day" | "month"; points: { date: string; bookings: number; revenue: number }[] };
  statusBreakdown: { status: string; count: number }[];
  collectionSplit: { type: "HOME" | "CENTER"; bookings: number; revenue: number }[];
  topTests: { name: string; bookings: number; revenue: number }[];
  operations: { scheduledToday: number; awaitingCollection: number; inProcess: number; reportsPending: number };
  coverage: { pincodes: string[]; pendingAreaRequests: number; catalogue: Partial<Record<"PARAMETER" | "PROFILE" | "PACKAGE" | "RADIOLOGY", number>> };
  phlebotomists: { id: string; name: string; phone: string; status: string; rating: number | null; bookings: number }[];
  recentBookings: { id: string; orderNumber: string; status: string; paymentStatus: string; total: number; collectionType: "HOME" | "CENTER"; createdAt: string; scheduledDate: string | null; patientName: string | null }[];
};

export const adminLabsApi = {
  list: () => request<AdminLab[]>("/admin/labs", adminAuthed()),
  dashboard: (id: string, range: LabDashboardRange) => request<LabDashboard>(`/admin/labs/${id}/dashboard?range=${range}`, adminAuthed()),
  get: (id: string) => request<AdminLab>(`/admin/labs/${id}`, adminAuthed()),
  create: (dto: CreateLabInput) => request<AdminLab>("/admin/labs", adminAuthed({ method: "POST", body: JSON.stringify(dto) })),
  update: (id: string, dto: UpdateLabInput) => request<AdminLab>(`/admin/labs/${id}`, adminAuthed({ method: "PATCH", body: JSON.stringify(dto) })),
  setCatalogue: (id: string, items: AdminLabCatalogueItem[]) =>
    request<AdminLabCatalogueItem[]>(`/admin/labs/${id}/catalogue`, adminAuthed({ method: "PATCH", body: JSON.stringify({ items }) })),
};

export type AdminPincodeNotifyRequest = {
  id: string;
  phone: string;
  pincode: string;
  status: "PENDING" | "NOTIFIED";
  createdAt: string;
};

export type AdminPincodeDemand = { pincode: string; total: number; pending: number; lastRequestedAt: string | null; covered: boolean };

export const adminPincodeNotifyApi = {
  list: () => request<AdminPincodeNotifyRequest[]>("/admin/pincode-notify-requests", adminAuthed()),
  demand: () => request<AdminPincodeDemand[]>("/admin/pincode-notify-requests/demand", adminAuthed()),
};

export type AdminServiceAreaRequest = {
  id: string;
  labId: string;
  pincode: string;
  note: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  createdAt: string;
  decidedAt: string | null;
  lab: { id: string; name: string; servicePincodes: string[] };
};

export const adminServiceAreaRequestsApi = {
  list: () => request<AdminServiceAreaRequest[]>("/admin/service-area-requests", adminAuthed()),
  decide: (id: string, status: "APPROVED" | "REJECTED") =>
    request<AdminServiceAreaRequest>(`/admin/service-area-requests/${id}`, adminAuthed({ method: "PATCH", body: JSON.stringify({ status }) })),
};

// ---------- Email logs ----------

export type AdminEmailLog = {
  id: string;
  toEmail: string;
  template: string;
  subject: string;
  status: "SENT" | "FAILED" | "SKIPPED";
  error: string | null;
  attempts: number;
  createdAt: string;
};

export const adminEmailLogsApi = {
  list: (status?: string) =>
    request<{ configured: boolean; counts: Record<string, number>; rows: AdminEmailLog[] }>(
      `/admin/email-logs${status ? `?status=${status}` : ""}`,
      adminAuthed(),
    ),
  sendTest: (to: string) =>
    request<{ status: "SENT" | "FAILED" | "SKIPPED"; error?: string }>(
      "/admin/email-logs/test",
      adminAuthed({ method: "POST", body: JSON.stringify({ to }) }),
    ),
};

export type AdminCity = { id: string; name: string; slug: string; isActive: boolean; freeHomeCollection?: boolean };

export type CityInput = { name: string; slug?: string; isActive?: boolean; freeHomeCollection?: boolean };

export const adminCitiesApi = {
  list: () => request<AdminCity[]>("/admin/cities", adminAuthed()),
  create: (dto: CityInput) => request<AdminCity>("/admin/cities", adminAuthed({ method: "POST", body: JSON.stringify(dto) })),
  update: (id: string, dto: CityInput) => request<AdminCity>(`/admin/cities/${id}`, adminAuthed({ method: "PATCH", body: JSON.stringify(dto) })),
  remove: (id: string) => request<{ deleted: boolean }>(`/admin/cities/${id}`, adminAuthed({ method: "DELETE" })),
};

export type AdminCallbackRequest = {
  id: string;
  phone: string;
  status: "NEW" | "CONTACTED";
  createdAt: string;
};

export const adminCallbackRequestsApi = {
  list: () => request<AdminCallbackRequest[]>("/admin/callback-requests", adminAuthed()),
  updateStatus: (id: string, status: "NEW" | "CONTACTED") =>
    request<AdminCallbackRequest>(`/admin/callback-requests/${id}`, adminAuthed({ method: "PATCH", body: JSON.stringify({ status }) })),
};

export type AdminPrescriptionLabStage =
  | "UPLOADED"
  | "UNDER_REVIEW"
  | "ACTION_REQUIRED"
  | "REVIEWED"
  | "READY_FOR_BOOKING"
  | "BOOKING_CONFIRMED"
  | null;

export type AdminPrescription = {
  id: string;
  fileUrl: string;
  note: string | null;
  status: "PENDING" | "REVIEWED";
  adminNote: string | null;
  createdAt: string;
  pincode: string | null;
  labStage: AdminPrescriptionLabStage;
  user: { name: string | null; phone: string };
  order: { id: string } | null;
  lab: { id: string; name: string } | null;
};

export const adminPrescriptionsApi = {
  list: () => request<AdminPrescription[]>("/admin/prescriptions", adminAuthed()),
  updateStatus: (id: string, status: "PENDING" | "REVIEWED", adminNote?: string) =>
    request<AdminPrescription>(
      `/admin/prescriptions/${id}`,
      adminAuthed({ method: "PATCH", body: JSON.stringify({ status, ...(adminNote !== undefined ? { adminNote } : {}) }) }),
    ),
  reassignLab: (id: string, labId: string) =>
    request<AdminPrescription>(
      `/admin/prescriptions/${id}/reassign-lab`,
      adminAuthed({ method: "PATCH", body: JSON.stringify({ labId }) }),
    ),
};

export type AdminCoupon = {
  id: string;
  code: string;
  type: "PERCENT" | "FLAT";
  value: number;
  minOrderValue: number | null;
  maxDiscount: number | null;
  startsAt: string | null;
  endsAt: string | null;
  usageLimit: number | null;
  perUserLimit: number | null;
  usedCount: number;
  status: "ACTIVE" | "INACTIVE";
  createdAt: string;
};

export type CouponInput = {
  code: string;
  type: "PERCENT" | "FLAT";
  value: number;
  minOrderValue?: number | null;
  maxDiscount?: number | null;
  startsAt?: string | null;
  endsAt?: string | null;
  usageLimit?: number | null;
  perUserLimit?: number | null;
  status?: "ACTIVE" | "INACTIVE";
};

export const adminCouponsApi = {
  list: () => request<AdminCoupon[]>("/admin/coupons", adminAuthed()),
  create: (dto: CouponInput) => request<AdminCoupon>("/admin/coupons", adminAuthed({ method: "POST", body: JSON.stringify(dto) })),
  update: (id: string, dto: Partial<CouponInput>) =>
    request<AdminCoupon>(`/admin/coupons/${id}`, adminAuthed({ method: "PATCH", body: JSON.stringify(dto) })),
  remove: (id: string) => request<{ deleted: boolean }>(`/admin/coupons/${id}`, adminAuthed({ method: "DELETE" })),
};

export type AdminReview = {
  id: string;
  rating: number;
  comment: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  createdAt: string;
  user: { name: string | null; phone: string };
  order: { orderNumber: string };
};

export const adminReviewsApi = {
  list: (status?: "PENDING" | "APPROVED" | "REJECTED") =>
    request<AdminReview[]>(`/admin/reviews${status ? `?status=${status}` : ""}`, adminAuthed()),
  setStatus: (id: string, status: "APPROVED" | "REJECTED") =>
    request<AdminReview>(`/admin/reviews/${id}`, adminAuthed({ method: "PATCH", body: JSON.stringify({ status }) })),
};

export const adminNotificationsApi = {
  registerDeviceToken: (token: string) =>
    request<{ ok: boolean }>("/admin/notifications/device-token", adminAuthed({ method: "POST", body: JSON.stringify({ token }) })),
};

// ---------- App banners (customer mobile app Home carousel) ----------

export type AdminAppBanner = { id: string; imageUrl: string; sortOrder: number; status: "ACTIVE" | "INACTIVE"; createdAt: string };

export const adminAppBannersApi = {
  list: () => request<AdminAppBanner[]>("/admin/app-banners", adminAuthed()),
  create: (image: File, sortOrder?: number) => {
    const form = new FormData();
    form.append("image", image);
    if (sortOrder !== undefined) form.append("sortOrder", String(sortOrder));
    return uploadRequest<AdminAppBanner>("/admin/app-banners", "POST", form);
  },
  update: (id: string, dto: { status?: "ACTIVE" | "INACTIVE"; sortOrder?: number }) =>
    request<AdminAppBanner>(
      `/admin/app-banners/${id}`,
      adminAuthed({
        method: "PATCH",
        body: JSON.stringify({ ...dto, ...(dto.sortOrder !== undefined ? { sortOrder: String(dto.sortOrder) } : {}) }),
      }),
    ),
  remove: (id: string) => request<{ ok: boolean }>(`/admin/app-banners/${id}`, adminAuthed({ method: "DELETE" })),
};

// ---------- Health banners (customer app Home slider) ----------

export type HealthBannerLinkType = "PACKAGE" | "TEST" | "CATEGORY" | "PACKAGES" | "URL" | "NONE";

export type AdminHealthBanner = {
  id: string;
  imageUrl: string;
  title: string;
  linkType: HealthBannerLinkType;
  linkValue: string | null;
  startDate: string;
  endDate: string;
  cityIds: string[];
  sortOrder: number;
  isActive: boolean;
};

export type HealthBannerInput = {
  title: string;
  linkType: HealthBannerLinkType;
  linkValue: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;
  cityIds: string[];
  isActive: boolean;
};

const healthBannerForm = (dto: Partial<HealthBannerInput>, image?: File | null) => {
  const form = new FormData();
  if (image) form.append("image", image);
  if (dto.title !== undefined) form.append("title", dto.title);
  if (dto.linkType !== undefined) form.append("linkType", dto.linkType);
  if (dto.linkValue !== undefined) form.append("linkValue", dto.linkValue);
  if (dto.startDate !== undefined) form.append("startDate", dto.startDate);
  if (dto.endDate !== undefined) form.append("endDate", dto.endDate);
  if (dto.cityIds !== undefined) form.append("cityIds", JSON.stringify(dto.cityIds));
  if (dto.isActive !== undefined) form.append("isActive", String(dto.isActive));
  return form;
};

export const adminHealthBannersApi = {
  list: () => request<AdminHealthBanner[]>("/admin/health-banners", adminAuthed()),
  create: (dto: HealthBannerInput, image: File) =>
    uploadRequest<AdminHealthBanner>("/admin/health-banners", "POST", healthBannerForm(dto, image)),
  update: (id: string, dto: Partial<HealthBannerInput>, image?: File | null) =>
    uploadRequest<AdminHealthBanner>(`/admin/health-banners/${id}`, "PATCH", healthBannerForm(dto, image)),
  reorder: (ids: string[]) =>
    request<AdminHealthBanner[]>("/admin/health-banners/reorder", adminAuthed({ method: "POST", body: JSON.stringify({ ids }) })),
  remove: (id: string) => request<{ ok: boolean }>(`/admin/health-banners/${id}`, adminAuthed({ method: "DELETE" })),
};

// ---------- Seasonal packages (app Home top row) ----------

export type AdminSeasonalItem = {
  id: string;
  packageId: string;
  cardTitle: string | null;
  cardSubtitle: string | null;
  imageUrl: string | null;
  sortOrder: number;
  package: { id: string; name: string; slug: string; imageUrl: string | null; status: "ACTIVE" | "INACTIVE" };
};

export type AdminSeasonalSection = {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  cityIds: string[];
  isActive: boolean;
  sortOrder: number;
  items: AdminSeasonalItem[];
};

export type SeasonalSectionInput = {
  title: string;
  startDate: string;
  endDate: string;
  cityIds: string[];
  isActive: boolean;
  items: { packageId: string; cardTitle: string | null; cardSubtitle: string | null }[];
};

export const adminSeasonalApi = {
  list: () => request<AdminSeasonalSection[]>("/admin/seasonal-sections", adminAuthed()),
  create: (dto: SeasonalSectionInput) =>
    request<AdminSeasonalSection>("/admin/seasonal-sections", adminAuthed({ method: "POST", body: JSON.stringify(dto) })),
  update: (id: string, dto: Partial<SeasonalSectionInput>) =>
    request<AdminSeasonalSection>(`/admin/seasonal-sections/${id}`, adminAuthed({ method: "PATCH", body: JSON.stringify(dto) })),
  setImage: (id: string, packageId: string, image: File) => {
    const form = new FormData();
    form.append("image", image);
    return uploadRequest<AdminSeasonalItem>(`/admin/seasonal-sections/${id}/items/${packageId}/image`, "POST", form);
  },
  clearImage: (id: string, packageId: string) =>
    request<{ ok: boolean }>(`/admin/seasonal-sections/${id}/items/${packageId}/image`, adminAuthed({ method: "DELETE" })),
  remove: (id: string) => request<{ ok: boolean }>(`/admin/seasonal-sections/${id}`, adminAuthed({ method: "DELETE" })),
};

// ---------- Home header theme (app Home top background) ----------

export type AdminHomeTheme = {
  id: string;
  name: string;
  backgroundImageUrl: string | null;
  gradient: string[];
  textColor: string | null;
  startDate: string;
  endDate: string;
  cityIds: string[];
  sortOrder: number;
  isActive: boolean;
};

export type HomeThemeInput = {
  name: string;
  gradient: string[];
  textColor: string;
  startDate: string;
  endDate: string;
  cityIds: string[];
  isActive: boolean;
  removeImage?: boolean;
};

const homeThemeForm = (dto: Partial<HomeThemeInput>, image?: File | null) => {
  const form = new FormData();
  if (image) form.append("image", image);
  if (dto.name !== undefined) form.append("name", dto.name);
  if (dto.gradient !== undefined) form.append("gradient", JSON.stringify(dto.gradient));
  if (dto.textColor !== undefined) form.append("textColor", dto.textColor);
  if (dto.startDate !== undefined) form.append("startDate", dto.startDate);
  if (dto.endDate !== undefined) form.append("endDate", dto.endDate);
  if (dto.cityIds !== undefined) form.append("cityIds", JSON.stringify(dto.cityIds));
  if (dto.isActive !== undefined) form.append("isActive", String(dto.isActive));
  if (dto.removeImage) form.append("removeImage", "true");
  return form;
};

export const adminHomeThemesApi = {
  list: () => request<AdminHomeTheme[]>("/admin/home-themes", adminAuthed()),
  create: (dto: HomeThemeInput, image?: File | null) => uploadRequest<AdminHomeTheme>("/admin/home-themes", "POST", homeThemeForm(dto, image)),
  update: (id: string, dto: Partial<HomeThemeInput>, image?: File | null) =>
    uploadRequest<AdminHomeTheme>(`/admin/home-themes/${id}`, "PATCH", homeThemeForm(dto, image)),
  remove: (id: string) => request<{ ok: boolean }>(`/admin/home-themes/${id}`, adminAuthed({ method: "DELETE" })),
};

// ---------- Home visit requests ("send a phlebotomist") ----------

export type HomeVisitStatus =
  | "REQUESTED"
  | "ASSIGNED"
  | "ON_THE_WAY"
  | "ARRIVED"
  | "TESTS_ADDED"
  | "COLLECTED"
  | "COMPLETED"
  | "CANCELLED"
  | "NO_SHOW";

export type AdminHomeVisit = {
  id: string;
  status: HomeVisitStatus;
  patientName: string;
  phone: string;
  age: number | null;
  gender: string | null;
  concern: string | null;
  address: string;
  city: string;
  pincode: string;
  preferredDate: string;
  preferredWindow: "MORNING" | "AFTERNOON" | "EVENING";
  windowLabel: string;
  eta: string | null;
  phlebotomist: { id: string; name: string | null; phone: string } | null;
  orderId: string | null;
  orderNumber: string | null;
  // Total of the tests on this visit (pay on collection); null until tests are added.
  orderTotal: number | null;
  // Set when admin entered the visit: PHONE | WHATSAPP | WALK_IN | OTHER, and who entered it.
  source: HomeVisitSource | null;
  createdBy: string | null;
  cancelReason: string | null;
  createdAt: string;
  customer: { name: string | null; phone: string };
};

export type HomeVisitSource = "PHONE" | "WHATSAPP" | "WALK_IN" | "OTHER";
export const HOME_VISIT_SOURCE_LABELS: Record<HomeVisitSource, string> = {
  PHONE: "Phone call",
  WHATSAPP: "WhatsApp",
  WALK_IN: "Walk-in",
  OTHER: "Other",
};

/** The fields of a home visit admin enters or corrects. */
export type AdminHomeVisitInput = {
  patientName: string;
  phone: string;
  age?: number;
  gender?: string;
  concern?: string;
  addressId?: string;
  address: string;
  city: string;
  pincode: string;
  preferredDate: string;
  preferredWindow: "MORNING" | "AFTERNOON" | "EVENING";
  source: HomeVisitSource;
};

export type HomeVisitCatalogueItem = {
  id: string;
  itemType: "PARAMETER" | "PROFILE" | "PACKAGE" | "RADIOLOGY";
  title: string;
  price: number;
};

export const adminHomeVisitsApi = {
  list: (filters: { city?: string; date?: string; status?: string }) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) if (v) qs.set(k, v);
    const suffix = qs.toString();
    return request<AdminHomeVisit[]>(`/admin/home-collection-requests${suffix ? `?${suffix}` : ""}`, adminAuthed());
  },
  assign: (id: string, phlebotomistId: string, eta?: string) =>
    request<AdminHomeVisit>(
      `/admin/home-collection-requests/${id}/assign`,
      adminAuthed({ method: "PATCH", body: JSON.stringify({ phlebotomistId, ...(eta ? { eta } : {}) }) }),
    ),
  setStatus: (id: string, status: "ON_THE_WAY" | "ARRIVED" | "NO_SHOW" | "CANCELLED", reason?: string) =>
    request<AdminHomeVisit>(
      `/admin/home-collection-requests/${id}/status`,
      adminAuthed({ method: "PATCH", body: JSON.stringify({ status, ...(reason ? { reason } : {}) }) }),
    ),
  create: (userId: string, dto: AdminHomeVisitInput) =>
    request<AdminHomeVisit>("/admin/home-collection-requests", adminAuthed({ method: "POST", body: JSON.stringify({ userId, ...dto }) })),
  update: (id: string, dto: Partial<Omit<AdminHomeVisitInput, "addressId">>) =>
    request<AdminHomeVisit>(`/admin/home-collection-requests/${id}`, adminAuthed({ method: "PATCH", body: JSON.stringify(dto) })),
  // First time: creates the visit's booking. After that: adds the tests to that same booking.
  addItems: (id: string, items: { itemType: HomeVisitCatalogueItem["itemType"]; itemId: string }[]) =>
    request<{ orderId: string; orderNumber: string; total: number; items: number; summary?: string }>(
      `/admin/home-collection-requests/${id}/items`,
      adminAuthed({ method: "POST", body: JSON.stringify({ items }) }),
    ),
  // Public catalogue search, used by the "add tests" picker.
  searchCatalogue: (search: string) =>
    request<{ items: HomeVisitCatalogueItem[] }>(`/catalogue/items?search=${encodeURIComponent(search)}&pageSize=20`).then((r) =>
      r.items.filter((i) => i.itemType !== "RADIOLOGY"),
    ),
};

export const adminCareersApi: CareersManagerApi = {
  listJobs: () => request<ManagedJobOpening[]>("/admin/careers/jobs", adminAuthed()),
  createJob: (dto) => request<ManagedJobOpening>("/admin/careers/jobs", adminAuthed({ method: "POST", body: JSON.stringify(dto) })),
  updateJob: (id, dto) => request<ManagedJobOpening>(`/admin/careers/jobs/${id}`, adminAuthed({ method: "PATCH", body: JSON.stringify(dto) })),
  deleteJob: (id) => request<{ deleted: boolean }>(`/admin/careers/jobs/${id}`, adminAuthed({ method: "DELETE" })),
  listApplications: () => request<JobApplication[]>("/admin/careers/applications", adminAuthed()),
  setApplicationStatus: (id, status) =>
    request<JobApplication>(`/admin/careers/applications/${id}`, adminAuthed({ method: "PATCH", body: JSON.stringify({ status }) })),
};
