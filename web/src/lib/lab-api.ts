import type { PhlebotomistRatings } from "@/components/admin/PhlebotomistRatings";
import { handleUnauthorized } from "@/lib/unauthorized";
import type { CareersManagerApi, JobApplication, ManagedJobOpening } from "@/lib/api";
import type { BookForPatientApi } from "@/components/booking/BookForPatient";
import type { NearbyCentre } from "@/lib/api";
import { pdfActions } from "@/lib/receipt-pdf";
const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3001";

export class LabApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function labAuthed(options?: RequestInit): RequestInit {
  const token = labSession.getToken();
  return {
    ...options,
    headers: { ...options?.headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  };
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...options?.headers },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401) handleUnauthorized("lab", options, () => labSession.clear());
    const message = body?.message ?? "Something went wrong — please try again";
    throw new LabApiError(Array.isArray(message) ? message[0] : message, res.status);
  }
  return body as T;
}

export type LabProfile = { id: string; email: string; name: string };

const LAB_TOKEN_KEY = "mdpathlabs_lab_token";
const LAB_KEY = "mdpathlabs_lab";

export const labSession = {
  save(accessToken: string, lab: LabProfile) {
    localStorage.setItem(LAB_TOKEN_KEY, accessToken);
    localStorage.setItem(LAB_KEY, JSON.stringify(lab));
  },
  getToken(): string | null {
    if (typeof window === "undefined") return null;
    return localStorage.getItem(LAB_TOKEN_KEY);
  },
  getLab(): LabProfile | null {
    if (typeof window === "undefined") return null;
    const raw = localStorage.getItem(LAB_KEY);
    return raw ? JSON.parse(raw) : null;
  },
  clear() {
    localStorage.removeItem(LAB_TOKEN_KEY);
    localStorage.removeItem(LAB_KEY);
  },
};

export type LabMe = {
  id: string;
  email: string;
  name: string;
  servicePincodes: string[];
  address: string | null;
  lat: number | null;
  lng: number | null;
};

export const labAuthApi = {
  login: (email: string, password: string) =>
    request<{ accessToken: string; lab: LabProfile }>("/lab/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  me: () => request<LabMe>("/lab/auth/me", labAuthed()),
  // The lab's map pin (both null removes it) — the additional collection charge is measured from it.
  setLocation: (lat: number | null, lng: number | null) =>
    request<LabMe>(
      "/lab/auth/me/location",
      labAuthed({ method: "PATCH", body: JSON.stringify({ lat, lng }) }),
    ),
};

export type LabOrder = {
  id: string;
  orderNumber: string;
  status:
    | "PENDING_PAYMENT"
    | "CONFIRMED"
    | "PHLEBOTOMIST_ASSIGNED"
    | "SAMPLE_COLLECTED"
    | "IN_LAB"
    | "REPORT_READY"
    | "CANCELLED";
  paymentMethod: "ONLINE" | "COD";
  // For Payment receipts: what's been received and what's still due.
  paymentStatus?: string;
  collectedAmount?: number | null;
  addOnTotal?: number | null;
  collectionType: "HOME" | "CENTER";
  collectionCenterId: string | null;
  scheduledDate: string | null;
  total: number;
  // Additional collection charge, and Go Green / printed reports (the lab prints them when true).
  collectionFee?: number;
  collectionDistanceKm?: number | null;
  printedReport?: boolean;
  printingCharge?: number;
  createdAt: string;
  user: { id: string; phone: string; name: string | null };
  items: { id: string; itemName: string; price: number }[];
  slot: { label: string } | null;
  address: { line1: string; city: string; pincode: string } | null;
  statusLogs: { status: string; note: string | null; createdAt: string }[];
  phlebotomist: {
    id: string;
    status: "ACTIVE" | "INACTIVE" | "ON_LEAVE";
    user: { name: string | null; phone: string };
  } | null;
  reports: LabReport[];
  assignmentRejectedReason: string | null;
  handedOverAt: string | null;
  sampleReceivedAt: string | null;
  sampleBarcode: string | null;
};

export type AvailablePhlebotomist = {
  id: string;
  name: string | null;
  phone: string;
  employeeCode: string;
  coverageCity: string | null;
  available: boolean;
  // No conflict found, but travel time couldn't be verified (address without a map location) —
  // selectable only with an explicit manual confirmation.
  needsReview: boolean;
  reason: string | null;
  // Set for an available phlebotomist whose visit would follow another one (e.g. same slot).
  note: string | null;
  plannedStart: string | null;
};

export const labOrdersApi = {
  tubes: (id: string) => request<import("@/components/OrderTubesList").OrderTubesResponse>(`/lab/orders/${id}/tubes`, labAuthed()),
  tubeByLabel: (label: string) =>
    request<{ order: { id: string; orderNumber: string; status: string } }>(`/lab/tubes/${encodeURIComponent(label)}`, labAuthed()),
  list: (status?: string) =>
    request<LabOrder[]>(`/lab/orders${status ? `?status=${status}` : ""}`, labAuthed()),
  get: (id: string) => request<LabOrder>(`/lab/orders/${id}`, labAuthed()),
  receiveSample: (id: string) =>
    request<LabOrder>(`/lab/orders/${id}/receive-sample`, labAuthed({ method: "PATCH" })),
  availablePhlebotomists: (id: string) =>
    request<AvailablePhlebotomist[]>(`/lab/orders/${id}/available-phlebotomists`, labAuthed()),
  updateStatus: (
    id: string,
    dto: {
      status: string;
      note?: string;
      phlebotomistId?: string;
      confirmUnverifiedTravel?: boolean;
    },
  ) =>
    request<LabOrder>(
      `/lab/orders/${id}/status`,
      labAuthed({ method: "PATCH", body: JSON.stringify(dto) }),
    ),
  // Brings a cancelled booking back for a new date and slot; `reactivation` says what happened to the money.
  reactivate: (id: string, dto: { scheduledDate: string; slotId: string; note?: string }) =>
    request<
      LabOrder & {
        reactivation?: { walletDebited: number; movedToCollection: number; switchedToCod: boolean };
      }
    >(`/lab/orders/${id}/reactivate`, labAuthed({ method: "POST", body: JSON.stringify(dto) })),
};

export type LabPhlebotomist = {
  id: string;
  employeeCode: string;
  vehicleType: string | null;
  vehicleNumber: string | null;
  status: "ACTIVE" | "INACTIVE" | "ON_LEAVE";
  user: { name: string | null; phone: string };
  rating?: number | null;
  ratingCount?: number;
};

export const labPhlebotomistsApi = {
  list: () => request<LabPhlebotomist[]>("/lab/phlebotomists", labAuthed()),
  ratings: (id: string) =>
    request<PhlebotomistRatings>(`/lab/phlebotomists/${id}/ratings`, labAuthed()),
  create: (dto: { phone: string; name: string; vehicleType?: string; vehicleNumber?: string }) =>
    request<LabPhlebotomist>(
      "/lab/phlebotomists",
      labAuthed({ method: "POST", body: JSON.stringify(dto) }),
    ),
  update: (
    id: string,
    dto: {
      name?: string;
      phone?: string;
      status?: string;
      vehicleType?: string;
      vehicleNumber?: string;
    },
  ) =>
    request<LabPhlebotomist>(
      `/lab/phlebotomists/${id}`,
      labAuthed({ method: "PATCH", body: JSON.stringify(dto) }),
    ),
  // Refused (400 with a message) while they still have bookings or home visits in hand.
  remove: (id: string) =>
    request<{ deleted: true }>(`/lab/phlebotomists/${id}`, labAuthed({ method: "DELETE" })),
  // Downloads the Excel file (.xlsx) the server builds — name from the server, e.g. phlebotomists-<lab>-<date>.xlsx.
  exportExcel: async () => {
    const res = await fetch(`${API_URL}/lab/phlebotomists/export`, labAuthed());
    if (!res.ok) {
      if (res.status === 401) handleUnauthorized("lab", undefined, () => labSession.clear());
      throw new LabApiError("Couldn't download the Excel file — please try again", res.status);
    }
    const blob = await res.blob();
    const name =
      /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ??
      "phlebotomists.xlsx";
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

export type LabReport = {
  id: string;
  fileUrl: string | null;
  /** The name the patient sees; set when the lab named it (required for a booking's second report onwards). */
  title?: string | null;
  status: "PENDING" | "UPLOADED" | "APPROVED";
  uploadedBy: string | null;
  approvedAt: string | null;
  createdAt: string;
};

export const labReportsApi = {
  // Multipart: no JSON content type, the browser sets the boundary.
  upload: async (orderId: string, file: File, title?: string): Promise<LabReport[]> => {
    const form = new FormData();
    if (title?.trim()) form.append("title", title.trim());
    form.append("file", file);
    const res = await fetch(
      `${API_URL}/lab/orders/${orderId}/reports`,
      labAuthed({ method: "POST", body: form }),
    );
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      if (res.status === 401) handleUnauthorized("lab", undefined, () => labSession.clear());
      const message =
        res.status === 413
          ? "The file is larger than 15 MB"
          : (body?.message ?? "Couldn't upload the report — please try again");
      throw new LabApiError(Array.isArray(message) ? message[0] : message, res.status);
    }
    return body as LabReport[];
  },
  remove: (orderId: string, reportId: string) =>
    request<LabReport[]>(
      `/lab/orders/${orderId}/reports/${reportId}`,
      labAuthed({ method: "DELETE" }),
    ),
  approve: (orderId: string, reportId: string) =>
    request<LabReport[]>(`/lab/orders/${orderId}/reports/${reportId}/approve`, labAuthed({ method: "POST" })),
  withdraw: (orderId: string, reportId: string, reason: string) =>
    request<LabReport[]>(
      `/lab/orders/${orderId}/reports/${reportId}/withdraw`,
      labAuthed({ method: "POST", body: JSON.stringify({ reason }) }),
    ),
};

export type LabResultRow = {
  parameterId: string;
  name: string;
  value: string | null;
  unit: string | null;
  enteredAt: string | null;
};

export const labResultsApi = {
  list: (orderId: string) => request<LabResultRow[]>(`/lab/orders/${orderId}/results`, labAuthed()),
  upsert: (orderId: string, dto: { parameterId: string; value: string; unit?: string }) =>
    request<LabResultRow>(
      `/lab/orders/${orderId}/results`,
      labAuthed({ method: "POST", body: JSON.stringify(dto) }),
    ),
};

export type LabCatalogueItem = {
  itemType: "PARAMETER" | "PROFILE" | "PACKAGE" | "RADIOLOGY";
  itemId: string;
  name?: string;
};

/** Bookings > "Create booking": the lab books for a patient (patient OTP, pay at collection) — same shapes as the partner portal. */
export const labBookingsApi: BookForPatientApi = {
  sendOtp: (phone) =>
    request(
      "/lab/bookings/patient/otp",
      labAuthed({ method: "POST", body: JSON.stringify({ phone }) }),
    ),
  verify: (phone, otp, name) =>
    request(
      "/lab/bookings/patient/verify",
      labAuthed({
        method: "POST",
        body: JSON.stringify({ phone, otp, ...(name ? { name } : {}) }),
      }),
    ),
  addAddress: (patientToken, address) =>
    request(
      "/lab/bookings/patient/addresses",
      labAuthed({ method: "POST", body: JSON.stringify({ patientToken, ...address }) }),
    ),
  quote: (input) =>
    request("/lab/bookings/quote", labAuthed({ method: "POST", body: JSON.stringify(input) })),
  create: (input) => request("/lab/bookings", labAuthed({ method: "POST", body: JSON.stringify(input) })),
};

/** The lab's own walk-in centre (a centre visit booked from the lab portal is at this lab). */
/** Approved doctors / clinics for the optional "Referred by" on a lab's booking. */
export const labReferrers = () => request<import("@/components/booking/ReferrerPicker").Referrer[]>("/lab/bookings/referrers", labAuthed());

export const labOwnCentre = () => request<NearbyCentre[]>("/lab/bookings/centre", labAuthed());

export const labCatalogueApi = {
  get: () =>
    request<{ available: LabCatalogueItem[]; selected: LabCatalogueItem[] }>(
      "/lab/catalogue",
      labAuthed(),
    ),
  set: (items: { itemType: "PARAMETER" | "PROFILE" | "PACKAGE" | "RADIOLOGY"; itemId: string }[]) =>
    request<LabCatalogueItem[]>(
      "/lab/catalogue",
      labAuthed({ method: "PATCH", body: JSON.stringify({ items }) }),
    ),
};

export type LabPrescriptionStage =
  | "UPLOADED"
  | "UNDER_REVIEW"
  | "ACTION_REQUIRED"
  | "REVIEWED"
  | "READY_FOR_BOOKING"
  | "BOOKING_CONFIRMED"
  | null;

export type LabPrescriptionRecommendedTest = {
  id: string;
  itemType: "PARAMETER" | "PROFILE" | "PACKAGE";
  itemId: string;
  name: string;
  shortDescription: string | null;
  price: number;
  mrp: number;
  available: boolean;
  unavailableNote: string | null;
  selected: boolean;
};

export type LabPrescriptionPatient = {
  name: string | null;
  phone: string;
  email: string | null;
  gender: string | null;
  dob: string | null;
  city: string | null;
};

export type LabPrescription = {
  id: string;
  fileUrl: string;
  note: string | null;
  status: "PENDING" | "REVIEWED";
  pincode: string | null;
  createdAt: string;
  labStage: LabPrescriptionStage;
  clarificationNote: string | null;
  patientReply: string | null;
  user: LabPrescriptionPatient;
  recommendedTests: LabPrescriptionRecommendedTest[];
};

export type LabSearchableCatalogueItem = {
  itemType: "PARAMETER" | "PROFILE" | "PACKAGE";
  itemId: string;
  name: string;
  shortDescription: string | null;
  price: number;
  mrp: number;
};

export const labPrescriptionsApi = {
  list: () => request<LabPrescription[]>("/lab/prescriptions", labAuthed()),
  get: (id: string) => request<LabPrescription>(`/lab/prescriptions/${id}`, labAuthed()),
  searchableCatalogue: () =>
    request<LabSearchableCatalogueItem[]>("/lab/prescriptions/catalogue/searchable", labAuthed()),
  recommend: (
    id: string,
    items: {
      itemType: "PARAMETER" | "PROFILE" | "PACKAGE";
      itemId: string;
      available?: boolean;
      unavailableNote?: string;
    }[],
  ) =>
    request<LabPrescription>(
      `/lab/prescriptions/${id}/recommended-tests`,
      labAuthed({ method: "PUT", body: JSON.stringify({ items }) }),
    ),
  requestClarification: (id: string, note: string) =>
    request<LabPrescription>(
      `/lab/prescriptions/${id}/action-required`,
      labAuthed({ method: "PATCH", body: JSON.stringify({ note }) }),
    ),
};

export type LabServiceAreaRequest = {
  id: string;
  pincode: string;
  note: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  createdAt: string;
  decidedAt: string | null;
};

export const labServiceAreasApi = {
  get: () =>
    request<{ servicePincodes: string[]; requests: LabServiceAreaRequest[] }>(
      "/lab/service-areas",
      labAuthed(),
    ),
  create: (dto: { pincode: string; note?: string }) =>
    request<LabServiceAreaRequest>(
      "/lab/service-areas",
      labAuthed({ method: "POST", body: JSON.stringify(dto) }),
    ),
};

// ---------- Home visits routed to this lab ----------
export type { AdminHomeVisit as LabHomeVisit, HomeVisitStatus } from "@/lib/admin-api";
import type { AdminHomeVisit as LabHomeVisitRow } from "@/lib/admin-api";

export const labHomeVisitsApi = {
  list: (filters: { date?: string; status?: string } = {}) => {
    const q = new URLSearchParams(
      Object.entries(filters).filter(([, v]) => v) as [string, string][],
    ).toString();
    return request<LabHomeVisitRow[]>(`/lab/home-visits${q ? `?${q}` : ""}`, labAuthed());
  },
  assign: (id: string, phlebotomistId: string) =>
    request<LabHomeVisitRow>(
      `/lab/home-visits/${id}/assign`,
      labAuthed({ method: "PATCH", body: JSON.stringify({ phlebotomistId }) }),
    ),
  setStatus: (
    id: string,
    status: "ON_THE_WAY" | "ARRIVED" | "NO_SHOW" | "CANCELLED",
    reason?: string,
  ) =>
    request<LabHomeVisitRow>(
      `/lab/home-visits/${id}/status`,
      labAuthed({
        method: "PATCH",
        body: JSON.stringify({ status, ...(reason ? { reason } : {}) }),
      }),
    ),
};

export const labCareersApi: CareersManagerApi = {
  listJobs: () => request<ManagedJobOpening[]>("/lab/careers/jobs", labAuthed()),
  createJob: (dto) =>
    request<ManagedJobOpening>(
      "/lab/careers/jobs",
      labAuthed({ method: "POST", body: JSON.stringify(dto) }),
    ),
  updateJob: (id, dto) =>
    request<ManagedJobOpening>(
      `/lab/careers/jobs/${id}`,
      labAuthed({ method: "PATCH", body: JSON.stringify(dto) }),
    ),
  deleteJob: (id) =>
    request<{ deleted: boolean }>(`/lab/careers/jobs/${id}`, labAuthed({ method: "DELETE" })),
  listApplications: () => request<JobApplication[]>("/lab/careers/applications", labAuthed()),
  setApplicationStatus: (id, status) =>
    request<JobApplication>(
      `/lab/careers/applications/${id}`,
      labAuthed({ method: "PATCH", body: JSON.stringify({ status }) }),
    ),
};

// Booking → Payment receipts (same as admin's, for this lab's own bookings).
async function fetchLabPdf(path: string): Promise<Blob> {
  const token = labSession.getToken();
  const res = await fetch(`${API_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) {
    if (res.status === 401) handleUnauthorized("lab", undefined, () => labSession.clear());
    const body = await res.json().catch(() => null);
    const message = body?.message ?? "Couldn't load the PDF";
    throw new LabApiError(Array.isArray(message) ? message[0] : message, res.status);
  }
  return res.blob();
}

/** Booking → patient's payment history (only this lab's bookings). */
export const labPatientPaymentsApi: import("@/components/admin/PatientPayments").PatientPaymentsApi = {
  forPatient: (patientId, page) =>
    request(`/lab/patients/${patientId}/receipts?page=${page}&limit=20`, labAuthed()),
  ...pdfActions((id, inline) => fetchLabPdf(`/lab/receipts/${id}/pdf${inline ? "?disposition=inline" : ""}`)),
  bookingPath: "/lab/bookings/$orderId",
};

export const labReceiptsApi: import("@/components/admin/OrderReceipts").OrderReceiptsApi = {
  list: (orderId) => request(`/lab/orders/${orderId}/receipts`, labAuthed()),
  recordPayment: (orderId, mode, amount) =>
    request(`/lab/orders/${orderId}/record-payment`, labAuthed({ method: "POST", body: JSON.stringify({ mode, ...(amount !== undefined ? { amount } : {}) }) })),
  send: (receiptId, channel) => request(`/lab/receipts/${receiptId}/send`, labAuthed({ method: "POST", body: JSON.stringify({ channel }) })),
  ...pdfActions((id, inline) => fetchLabPdf(`/lab/receipts/${id}/pdf${inline ? "?disposition=inline" : ""}`)),
};
