import { handleUnauthorized } from "@/lib/unauthorized";
const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3001";

export const apiFileUrl = (path: string) => `${API_URL}${path}`;

export class ApiError extends Error {
  status: number;
  retryAfterSeconds: number | undefined;

  constructor(message: string, status: number, retryAfterSeconds?: number) {
    super(message);
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...options?.headers },
  });

  const body = await res.json().catch(() => null);

  if (!res.ok) {
  if (res.status === 401) handleUnauthorized("patient", options, () => session.clear());
    const message = body?.message ?? "Something went wrong — please try again";
    throw new ApiError(Array.isArray(message) ? message[0] : message, res.status, body?.retryAfterSeconds);
  }

  return body as T;
}

/** Saves a PDF the API sends (with the patient's token) as a file download; the API's message on failure. */
async function downloadPdf(path: string, fileName: string): Promise<void> {
  const options = authed();
  const res = await fetch(`${API_URL}${path}`, options);
  if (!res.ok) {
    if (res.status === 401) handleUnauthorized("patient", options, () => session.clear());
    const body = await res.json().catch(() => null);
    const message = body?.message ?? "Couldn't download the file — please try again";
    throw new ApiError(Array.isArray(message) ? message[0] : message, res.status);
  }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** One payment received on a booking, with its own receipt number (wallet part, online payment, cash / UPI). */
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
export type PaymentHistory = { items: PaymentReceipt[]; total: number; page: number; limit: number; totalPaid: number };

export const RECEIPT_MODE_LABEL: Record<PaymentReceipt["mode"], string> = { WALLET: "Wallet", ONLINE: "Paid online", CASH: "Cash", UPI: "UPI" };

export const receiptsApi = {
  /** Payment history: every payment, newest first. */
  history: (page = 1) => request<PaymentHistory>(`/receipts?page=${page}&limit=20`, authed()),
  forOrder: (orderId: string) => request<PaymentReceipt[]>(`/orders/${orderId}/receipts`, authed()),
  download: (r: Pick<PaymentReceipt, "id" | "receiptNumber">) => downloadPdf(`/receipts/${r.id}/pdf`, `MDPathLab-Receipt-${r.receiptNumber}.pdf`),
};

function authed(options?: RequestInit): RequestInit {
  const token = session.getToken();
  return { ...options, headers: { ...options?.headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) } };
}

export type AuthUser = {
  id: string;
  phone: string;
  name: string | null;
  email?: string | null;
  role: "PATIENT" | "PHLEBOTOMIST";
  isProfileComplete: boolean;
};

export type Profile = {
  id: string;
  phone: string;
  role: "PATIENT" | "PHLEBOTOMIST";
  name: string | null;
  email: string | null;
  emailNotifications?: boolean;
  dob: string | null;
  gender: "MALE" | "FEMALE" | "OTHER" | null;
  city: string | null;
};

export const authApi = {
  requestOtp: (phone: string) =>
    request<{ message: string; expiresInSeconds: number; devCode?: string }>("/auth/otp/request", {
      method: "POST",
      body: JSON.stringify({ phone }),
    }),

  verifyOtp: (phone: string, code: string, termsAccepted?: boolean) =>
    request<{ accessToken: string; user: AuthUser }>("/auth/otp/verify", {
      method: "POST",
      body: JSON.stringify({ phone, code, ...(termsAccepted !== undefined ? { termsAccepted } : {}) }),
    }),

  me: () => request<{ user: Profile }>("/auth/me", authed()),

  completeProfile: (dto: { name: string; email: string; gender?: "MALE" | "FEMALE" | "OTHER"; dob?: string; city?: string }) =>
    request<{ user: AuthUser }>("/auth/me", authed({ method: "PATCH", body: JSON.stringify(dto) })),

  setEmailNotifications: (emailNotifications: boolean) =>
    request<{ email: string | null; emailNotifications: boolean }>(
      "/auth/me/email-preferences",
      authed({ method: "PATCH", body: JSON.stringify({ emailNotifications }) }),
    ),

  // Can this account be deleted right now — and if not, why (an open booking or home visit).
  deletionCheck: () =>
    request<{
      canDelete: boolean;
      reason: string | null;
      walletBalance: number;
      openBookings: { orderNumber: string; status: string }[];
      openHomeVisits: number;
      paymentInProgress: boolean;
    }>("/auth/me/deletion", authed()),

  deleteAccount: () => request<{ deleted: boolean }>("/auth/me", authed({ method: "DELETE" })),

  requestPhoneChangeOtp: (newPhone: string) =>
    request<{ message: string; expiresInSeconds: number; devCode?: string }>(
      "/auth/change-phone/request",
      authed({ method: "POST", body: JSON.stringify({ newPhone }) }),
    ),

  verifyPhoneChangeOtp: (newPhone: string, code: string) =>
    request<{ accessToken: string; user: AuthUser }>(
      "/auth/change-phone/verify",
      authed({ method: "POST", body: JSON.stringify({ newPhone, code }) }),
    ),
};

const TOKEN_KEY = "mdpathlabs_token";
const USER_KEY = "mdpathlabs_user";

export const session = {
  save(accessToken: string, user: AuthUser) {
    localStorage.setItem(TOKEN_KEY, accessToken);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  },
  getToken(): string | null {
    if (typeof window === "undefined") return null;
    return localStorage.getItem(TOKEN_KEY);
  },
  getUser(): AuthUser | null {
    if (typeof window === "undefined") return null;
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  },
  clear() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  },
};

export type CatalogueItemType = "PARAMETER" | "PROFILE" | "PACKAGE" | "RADIOLOGY";

export type CatalogueItem = {
  id: string;
  name: string;
  slug: string;
  price: number;
  mrp: number;
  reportTimeHours?: number;
};

export type FamilyMember = {
  id: string;
  name: string;
  relation: string;
  gender: "MALE" | "FEMALE" | "OTHER" | null;
  dob: string | null;
  age: number | null;
};

export type Address = {
  id: string;
  label: string | null;
  houseNo: string | null;
  line1: string;
  landmark: string | null;
  city: string;
  state: string | null;
  pincode: string;
  lat: number | null;
  lng: number | null;
  phone: string | null;
  isDefault: boolean;
};

export type NewAddressInput = {
  label?: string;
  houseNo?: string;
  line1: string;
  landmark?: string;
  city: string;
  state?: string;
  pincode: string;
  lat?: number;
  lng?: number;
  phone?: string;
  isDefault?: boolean;
};

export const patientsApi = {
  listFamilyMembers: () => request<FamilyMember[]>("/patients/me/family-members", authed()),
  addFamilyMember: (dto: { name: string; relation: string; gender?: string; dob?: string; age?: number }) =>
    request<FamilyMember>("/patients/me/family-members", authed({ method: "POST", body: JSON.stringify(dto) })),

  listAddresses: () => request<Address[]>("/patients/me/addresses", authed()),
  addAddress: (dto: NewAddressInput) =>
    request<Address>("/patients/me/addresses", authed({ method: "POST", body: JSON.stringify(dto) })),
  updateAddress: (id: string, dto: NewAddressInput) =>
    request<Address>(`/patients/me/addresses/${id}`, authed({ method: "PATCH", body: JSON.stringify(dto) })),
  // Refused (409) while a booking still needs the address for the visit; the message names the booking.
  deleteAddress: (id: string) => request<{ deleted: true }>(`/patients/me/addresses/${id}`, authed({ method: "DELETE" })),
};

export type Slot = {
  id: string;
  label: string;
  startTime: string;
  endTime: string;
  available: boolean;
  // Already started today (not full) — older API responses omit it.
  isPast?: boolean;
  remainingCapacity: number | null;
};

export const slotsApi = {
  // date/collectionType/collectionCenterId are required by the backend — availability is
  // date- and scope-aware, never a single static list. Backend computes `available` (folding in
  // isActive, past-time, and capacity) — this is never recalculated on the frontend.
  list: (params: { date: string; collectionType: "HOME" | "CENTER"; collectionCenterId?: string }) => {
    const query = new URLSearchParams({ date: params.date, collectionType: params.collectionType });
    if (params.collectionCenterId) query.set("collectionCenterId", params.collectionCenterId);
    return request<Slot[]>(`/slots?${query.toString()}`);
  },
};

export type CartItem = {
  id: string;
  itemType: CatalogueItemType;
  itemId: string;
  familyMemberId: string | null;
  catalogueItem: CatalogueItem | null;
};

export const cartApi = {
  list: (cityId?: string) =>
    request<{ items: CartItem[]; subtotal: number }>(`/cart${cityId ? `?cityId=${encodeURIComponent(cityId)}` : ""}`, authed()),
  add: (dto: { itemType: CatalogueItemType; itemId: string; familyMemberId?: string }) =>
    request<CartItem>("/cart", authed({ method: "POST", body: JSON.stringify(dto) })),
  updatePatient: (id: string, familyMemberId: string | null) =>
    request<CartItem>(`/cart/${id}`, authed({ method: "PATCH", body: JSON.stringify({ familyMemberId: familyMemberId ?? "" }) })),
  remove: (id: string) => request<{ deleted: boolean }>(`/cart/${id}`, authed({ method: "DELETE" })),
  clear: () => request<{ count: number }>("/cart", authed({ method: "DELETE" })),
};

export type CollectionCentre = {
  id: string;
  name: string;
  address: string;
  phone: string | null;
  lat: number | null;
  lng: number | null;
};

/** A centre for a centre-visit booking: a partner lab shown as "MD Path Lab Collection Centre". */
export type NearbyCentre = CollectionCentre & { distanceKm: number | null; inYourArea: boolean; /** Only for doctors / clinics / the lab portal. */ labName?: string };

export const collectionCentresApi = {
  list: () => request<CollectionCentre[]>("/collection-centers"),
  /** One city's centres (all centres without a city); nearest first with distanceKm when a position is given. */
  inCity: (cityId: string | undefined, pos?: { lat: number; lng: number } | null) => {
    const params = new URLSearchParams();
    if (cityId) params.set("cityId", cityId);
    if (pos) {
      params.set("lat", String(pos.lat));
      params.set("lng", String(pos.lng));
    }
    const q = params.toString();
    return request<(CollectionCentre & { distanceKm: number | null })[]>(`/collection-centers${q ? `?${q}` : ""}`);
  },
  /** Centres that do every test in the cart, nearest to the pincode (and map pin, if known) first. */
  nearby: (q: { pincode?: string; lat?: number | null; lng?: number | null; items: { itemType: string; itemId: string }[] }) => {
    const params = new URLSearchParams({ items: q.items.map((i) => `${i.itemType}:${i.itemId}`).join(",") });
    if (q.pincode) params.set("pincode", q.pincode);
    if (q.lat != null && q.lng != null) {
      params.set("lat", String(q.lat));
      params.set("lng", String(q.lng));
    }
    return request<NearbyCentre[]>(`/collection-centers?${params.toString()}`);
  },
};

export type Coupon = {
  id: string;
  code: string;
  type: "PERCENT" | "FLAT";
  value: number;
  minOrderValue: number | null;
  maxDiscount: number | null;
  endsAt: string | null;
};

export const couponsApi = {
  apply: (code: string, subtotal: number) =>
    request<{ discount: number; coupon: { code: string } }>(
      "/coupons/apply",
      authed({ method: "POST", body: JSON.stringify({ code, subtotal }) }),
    ),
  list: () => request<Coupon[]>("/coupons", authed()),
  /** "Activate a coupon" on the dashboard — confirms a code is genuinely valid, no cart needed. */
  activate: (code: string) => request<Coupon>("/coupons/activate", authed({ method: "POST", body: JSON.stringify({ code }) })),
};

export type WalletTransaction = {
  id: string;
  type: "CREDIT" | "DEBIT";
  amount: number;
  reason: string;
  orderId: string | null;
  order: { orderNumber: string } | null;
  createdAt: string;
};

export type WalletTopupOrder = {
  razorpayOrderId: string;
  amount: number;
  currency: string;
  keyId: string;
  userId: string;
};

export const walletApi = {
  get: () => request<{ balance: number; transactions: WalletTransaction[] }>("/wallet", authed()),
  createTopupOrder: (amount: number) =>
    request<WalletTopupOrder>("/wallet/topup/order", authed({ method: "POST", body: JSON.stringify({ amount }) })),
  verifyTopup: (dto: { razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string }) =>
    request<{ balance: number; transactions: WalletTransaction[] }>(
      "/wallet/topup/verify",
      authed({ method: "POST", body: JSON.stringify(dto) }),
    ),
};

export type OrderItem = {
  id: string;
  itemType: CatalogueItemType;
  itemId: string;
  itemName: string;
  mrp: number;
  price: number;
  familyMemberId: string | null;
  familyMember?: { name: string; relation: string } | null;
};

export type OrderStatus =
  | "PENDING_PAYMENT"
  | "CONFIRMED"
  | "PHLEBOTOMIST_ASSIGNED"
  | "SAMPLE_COLLECTED"
  | "IN_LAB"
  | "REPORT_READY"
  | "CANCELLED";

export type OrderStatusLog = {
  id: string;
  status: OrderStatus;
  note: string | null;
  changedBy: string | null;
  createdAt: string;
};

// Tests the phlebotomist asks to add at the door — only added to the order once the patient confirms.
export type OrderAddOn = {
  id: string;
  orderId: string;
  status: "PENDING" | "CONFIRMED" | "REJECTED" | "CANCELLED" | "EXPIRED";
  items: { itemType: string; itemId: string; itemName: string; mrp: number; price: number }[];
  amount: number;
  note: string | null;
  expiresAt: string;
  respondedAt: string | null;
  createdAt: string;
};

export type TrackingStatus = "PENDING_PAYMENT" | "CONFIRMED" | "ASSIGNED" | "ON_THE_WAY" | "SAMPLE_COLLECTED" | "IN_LAB" | "REPORT_READY" | "CANCELLED";

export type Order = {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: "PENDING" | "PAID" | "FAILED" | "REFUNDED";
  paymentMethod: "ONLINE" | "COD";
  collectionType: "HOME" | "CENTER";
  subtotal: number;
  discount: number;
  collectionFee: number;
  walletAmountUsed: number;
  total: number;
  scheduledDate: string | null;
  createdAt: string;
  items: OrderItem[];
  slot: Slot | null;
  address: Address | null;
  collectionCenter: CollectionCentre | null;
  // Set when this order was routed to a partner Lab — either a HOME booking matched by pincode,
  // or a radiology (X-Ray/CT/MRI) centre visit, which is always routed this way (see
  // OrdersService.priceOrder). Tells the customer exactly where to go for a radiology visit.
  lab: { id: string; name: string; address: string | null } | null;
  phlebotomist: { id: string; user: { name: string | null; phone: string }; experienceYears?: number | null } | null;
  coupon: { code: string } | null;
  statusLogs?: OrderStatusLog[];
  // The live timeline (GET /orders/:id): the step to show — ON_THE_WAY is a time, not a status — and when each happened.
  trackingStatus?: TrackingStatus;
  assignedAt?: string | null;
  sampleCollectedAt?: string | null;
  inLabAt?: string | null;
  reportReadyAt?: string | null;
  cancelledAt?: string | null;
  // title: the lab's name for the report (a booking's second report onwards); name: the file name to show.
  reports: { id: string; fileUrl: string; status: string; approvedAt: string | null; title?: string | null; name?: string }[];
  review: { id: string; rating: number; comment: string | null; status: "PENDING" | "APPROVED" | "REJECTED" } | null;
  // The patient's rating of the phlebotomist who collected the sample (GET /orders/:id), and whether it can be given now.
  phlebotomistRating?: { rating: number; comment: string | null; createdAt: string } | null;
  canRatePhlebotomist?: boolean;
  // Phlebotomist-workflow-only fields — deliberately not part of `status` (see the backend
  // schema comment on Order.reachedAt) but needed to show a finer-grained sub-status than the
  // coarse OrderStatus timeline provides.
  assignmentStatus: "PENDING" | "ACCEPTED" | "REJECTED" | null;
  onTheWayAt: string | null;
  reachedAt: string | null;
  collectionOtp: string | null;
  collectionOtpVerifiedAt: string | null;
  handedOverAt: string | null;
  sampleReceivedAt: string | null;
  addOnTotal?: number;
  addOns?: OrderAddOn[];
  // Additional collection charge (collectionFee) is for an address farther than the free distance from the lab.
  collectionDistanceKm?: number | null;
  // Go Green: false = digital reports only. true = printed reports for printingCharge.
  printedReport?: boolean;
  printingCharge?: number;
  // The phlebotomist's expected arrival, and their last "running late" message.
  expectedArrivalAt?: string | null;
  delayNotifiedAt?: string | null;
  delayMinutes?: number | null;
};

export type OrderQuote = {
  subtotal: number;
  discount: number;
  collectionFee: number;
  feeCalculable: boolean;
  distanceKm: number | null;
  withinRange: boolean;
  nearestCentreName: string | null;
  // collectionFee applies beyond farCollectionKm from the lab. printingCharge is 0 with Go Green; printingChargeRate
  // is what printed reports would cost.
  farCollectionKm?: number | null;
  collectionChargeTiers?: { aboveKm: number; charge: number }[];
  printedReport?: boolean;
  printingCharge?: number;
  // Printed reports: no charge on the bill — the patient agrees to pay courier / postage (this text) instead.
  printedReportTerms?: string;
  walletBalance: number;
  walletUsed: number;
  total: number;
};

export type CheckoutItemInput = { itemType: CatalogueItemType; itemId: string; familyMemberId?: string };

export const ordersApi = {
  confirmAddOn: (orderId: string, addOnId: string) =>
    request<OrderAddOn>(`/orders/${orderId}/add-ons/${addOnId}/confirm`, authed({ method: "POST" })),
  rejectAddOn: (orderId: string, addOnId: string) =>
    request<OrderAddOn>(`/orders/${orderId}/add-ons/${addOnId}/reject`, authed({ method: "POST" })),

  quote: (dto: {
    collectionType: "HOME" | "CENTER";
    addressId?: string;
    collectionCenterId?: string;
    cityId?: string;
    couponCode?: string;
    useWallet?: boolean;
    printedReport?: boolean;
    items: CheckoutItemInput[];
    prescriptionId?: string;
  }) => request<OrderQuote>("/orders/quote", authed({ method: "POST", body: JSON.stringify(dto) })),

  checkout: (dto: CheckoutRequest & {
    paymentMethod: "ONLINE" | "COD";
    razorpay_order_id?: string;
    razorpay_payment_id?: string;
    razorpay_signature?: string;
  }) => request<Order>("/orders/checkout", authed({ method: "POST", body: JSON.stringify(dto) })),

  // Pay first, then book — step 1: the server prices this booking, holds the slot and opens a Razorpay order.
  razorpayCheckoutOrder: (dto: CheckoutRequest) =>
    request<{ orderId: string; amount: number; currency: string; keyId: string }>(
      "/orders/checkout/razorpay-order",
      authed({ method: "POST", body: JSON.stringify(dto) }),
    ),

  list: () => request<Order[]>("/orders", authed()),
  get: (id: string) => request<Order>(`/orders/${id}`, authed()),
  cancel: (id: string, reason?: string) =>
    request<Order>(`/orders/${id}/cancel`, authed({ method: "POST", body: JSON.stringify({ ...(reason ? { reason } : {}) }) })),
  // The payment receipt PDF of a paid booking — downloaded straight to the device.
  // Once per booking, after the sample is collected.
  ratePhlebotomist: (id: string, dto: { rating: number; comment?: string }) =>
    request<{ id: string; rating: number; comment: string | null; createdAt: string }>(`/orders/${id}/phlebotomist-rating`, authed({ method: "POST", body: JSON.stringify(dto) })),
};

/** What is being booked — the same fields for the price quote, the Razorpay order and the booking. */
export type CheckoutRequest = {
  collectionType: "HOME" | "CENTER";
  addressId?: string;
  collectionCenterId?: string;
  cityId?: string;
  slotId: string;
  scheduledDate: string;
  couponCode?: string;
  useWallet?: boolean;
  printedReport?: boolean;
  // Must be true with printedReport: the patient agreed to the courier / postage charges.
  printedReportTermsAccepted?: boolean;
  items?: CheckoutItemInput[];
  prescriptionId?: string;
};

export const paymentsApi = {
  createRazorpayOrder: (orderId: string) =>
    request<{ razorpayOrderId: string; amount: number; currency: string; keyId: string }>(
      `/orders/${orderId}/razorpay/create-order`,
      authed({ method: "POST" }),
    ),
  verify: (orderId: string, dto: { razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string }) =>
    request<Order>(`/orders/${orderId}/razorpay/verify`, authed({ method: "POST", body: JSON.stringify(dto) })),
};

export type PublicReview = {
  id: string;
  rating: number;
  comment: string | null;
  createdAt: string;
  reviewerName: string;
  city: string | null;
  packageName: string | null;
};

export const reviewsApi = {
  list: () => request<PublicReview[]>("/reviews"),
  submit: (dto: { orderId: string; rating: number; comment?: string }) =>
    request<{ id: string; rating: number; comment: string | null }>("/reviews", authed({ method: "POST", body: JSON.stringify(dto) })),
};

export type SiteStats = {
  customersServed: number;
  testsProcessed: number;
  averageRating: number | null;
  reviewCount: number;
};

export const statsApi = {
  get: () => request<SiteStats>("/stats"),
};

export type Offer = {
  id: string;
  title: string;
  subtitle: string | null;
  imageUrl: string;
  ctaLabel: string;
  ctaLink: string | null;
};

export const offersApi = {
  list: () => request<Offer[]>("/offers"),
};

export type BlogPost = {
  id: string;
  title: string;
  slug: string;
  category: string;
  excerpt: string;
  content: string;
  coverImageUrl: string;
  readTimeMinutes: number;
  publishedAt: string | null;
};

export const blogApi = {
  list: () => request<BlogPost[]>("/blog"),
  get: (slug: string) => request<BlogPost>(`/blog/${slug}`),
};

export type SiteSettings = {
  /** Admin-replaced page banners: { [page]: "/uploads/page-banners/…" } (see lib/page-banners.ts). */
  pageBanners?: Record<string, string> | null;
  logoUrl: string | null;
  faviconUrl: string | null;
  bannerUrl: string | null;
  address: string | null;
  email: string | null;
  phone: string | null;
  appStoreUrl: string | null;
  playStoreUrl: string | null;
  onlinePaymentEnabled: boolean;
  codEnabled: boolean;
  privacyPolicyContent: string | null;
  termsConditionsContent: string | null;
};

export const settingsApi = {
  get: () => request<SiteSettings>("/settings"),
};

export type ContactQueryInput = {
  name: string;
  phone: string;
  email?: string;
  message: string;
};

export const contactApi = {
  submit: (dto: ContactQueryInput) =>
    request<{ id: string }>("/contact", { method: "POST", body: JSON.stringify(dto) }),
};

export type City = { id: string; name: string; slug: string; isActive: boolean };

export const citiesApi = {
  list: () => request<City[]>("/cities"),
};

export const callbackRequestsApi = {
  submit: (phone: string) => request<{ id: string }>("/callback-requests", { method: "POST", body: JSON.stringify({ phone }) }),
};

export type FranchiseInquiryInput = {
  name: string;
  phone: string;
  email?: string;
  city: string;
  investmentCapacity: string;
  message?: string;
};

export const franchiseApi = {
  submit: (dto: FranchiseInquiryInput) =>
    request<{ id: string }>("/franchise-inquiries", { method: "POST", body: JSON.stringify(dto) }),
};

export type EmploymentType = "FULL_TIME" | "PART_TIME" | "CONTRACT" | "INTERNSHIP";
export const EMPLOYMENT_TYPE_LABEL: Record<EmploymentType, string> = {
  FULL_TIME: "Full-time",
  PART_TIME: "Part-time",
  CONTRACT: "Contract",
  INTERNSHIP: "Internship",
};

export type JobOpening = {
  id: string;
  slug: string;
  title: string;
  department: string | null;
  location: string;
  employmentType: EmploymentType;
  experience: string | null;
  salary: string | null;
  openings: number;
  description: string;
  requirements: string | null;
  createdAt: string;
  postedBy: string;
};

export type JobApplicationInput = {
  name: string;
  phone: string;
  email?: string;
  city?: string;
  experience?: string;
  message?: string;
};

export const careersApi = {
  list: () => request<JobOpening[]>("/careers/jobs"),
  get: (slug: string) => request<JobOpening>(`/careers/jobs/${encodeURIComponent(slug)}`),
  apply: async (slug: string, dto: JobApplicationInput, resume: File | null) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(dto)) if (v) form.append(k, v);
    if (resume) form.append("resume", resume);
    const res = await fetch(`${API_URL}/careers/jobs/${encodeURIComponent(slug)}/apply`, { method: "POST", body: form });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      const message = body?.message ?? "Something went wrong — please try again";
      throw new ApiError(Array.isArray(message) ? message[0] : message, res.status, body?.retryAfterSeconds);
    }
    return body as { id: string; jobTitle: string; message: string };
  },
};

// Admin and partner-lab dashboards manage openings through the same shape (see CareersManager).
export type ManagedJobOpening = Omit<JobOpening, "postedBy"> & {
  status: "OPEN" | "CLOSED";
  labId: string | null;
  lab: { id: string; name: string } | null;
  _count: { applications: number };
};
export type JobOpeningInput = Partial<{
  title: string;
  department: string;
  location: string;
  employmentType: EmploymentType;
  experience: string;
  salary: string;
  openings: number;
  description: string;
  requirements: string;
  status: "OPEN" | "CLOSED";
}>;
export type JobApplicationStatus = "NEW" | "SHORTLISTED" | "REJECTED" | "HIRED";
export type JobApplication = {
  id: string;
  jobId: string;
  name: string;
  phone: string;
  email: string | null;
  city: string | null;
  experience: string | null;
  message: string | null;
  resumeUrl: string | null;
  status: JobApplicationStatus;
  createdAt: string;
  job: { id: string; title: string; location: string; lab: { name: string } | null };
};
export type CareersManagerApi = {
  listJobs: () => Promise<ManagedJobOpening[]>;
  createJob: (dto: JobOpeningInput) => Promise<ManagedJobOpening>;
  updateJob: (id: string, dto: JobOpeningInput) => Promise<ManagedJobOpening>;
  deleteJob: (id: string) => Promise<{ deleted: boolean }>;
  listApplications: () => Promise<JobApplication[]>;
  setApplicationStatus: (id: string, status: JobApplicationStatus) => Promise<JobApplication>;
};

export type ServiceabilityResult = { available: boolean; labId: string | null };

export const labsApi = {
  checkServiceability: (pincode: string, items: CheckoutItemInput[] = []) =>
    request<ServiceabilityResult>("/labs/serviceability", { method: "POST", body: JSON.stringify({ pincode, items }) }),
};

export const pincodeNotifyApi = {
  submit: (phone: string, pincode: string) =>
    request<{ id: string }>("/pincode-notify-requests", { method: "POST", body: JSON.stringify({ phone, pincode }) }),
};

export type PrescriptionLabStage =
  | "UPLOADED"
  | "UNDER_REVIEW"
  | "ACTION_REQUIRED"
  | "REVIEWED"
  | "READY_FOR_BOOKING"
  | "BOOKING_CONFIRMED"
  | null;

export type PrescriptionRecommendedTest = {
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

export type Prescription = {
  id: string;
  orderId: string | null;
  fileUrl: string;
  note: string | null;
  status: "PENDING" | "REVIEWED";
  createdAt: string;
  labStage: PrescriptionLabStage;
  clarificationNote: string | null;
  patientReply: string | null;
  lab: { id: string; name: string } | null;
  recommendedTests: PrescriptionRecommendedTest[];
};

export const prescriptionsApi = {
  upload: async (file: File, opts?: { orderId?: string; note?: string; pincode?: string }) => {
    const form = new FormData();
    form.append("file", file);
    if (opts?.orderId) form.append("orderId", opts.orderId);
    if (opts?.note) form.append("note", opts.note);
    if (opts?.pincode) form.append("pincode", opts.pincode);

    const token = session.getToken();
    const res = await fetch(`${API_URL}/prescriptions`, {
      method: "POST",
      body: form,
      ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      const message = body?.message ?? "Something went wrong — please try again";
      throw new ApiError(Array.isArray(message) ? message[0] : message, res.status);
    }
    return body as Prescription;
  },

  listMine: () => request<Prescription[]>("/prescriptions/me", authed()),
  get: (id: string) => request<Prescription>(`/prescriptions/${id}`, authed()),
  confirmTests: (id: string, selections: { recommendedTestId: string; selected: boolean }[]) =>
    request<Prescription>(`/prescriptions/${id}/confirm-tests`, authed({ method: "POST", body: JSON.stringify({ selections }) })),
  replyClarification: (id: string, reply: string) =>
    request<Prescription>(`/prescriptions/${id}/clarification-reply`, authed({ method: "POST", body: JSON.stringify({ reply }) })),
};

// The same notifications the app gets (bookings, home visits, reports, wallet…), newest first.
export type UserNotification = {
  id: string;
  title: string;
  body: string;
  type: string | null;
  status: string | null;
  orderId?: string;
  homeVisitId?: string;
  prescriptionId?: string;
  read: boolean;
  createdAt: string;
};

export const notificationsApi = {
  registerDeviceToken: (token: string) =>
    request<{ ok: boolean }>("/notifications/device-token", authed({ method: "POST", body: JSON.stringify({ token }) })),
  list: (limit = 20) => request<UserNotification[]>(`/notifications?limit=${limit}`, authed()),
  markAllRead: () => request<{ ok: boolean }>("/notifications/read-all", authed({ method: "POST" })),
};

// ---------- Home visit ("send a phlebotomist", tests decided at the door) ----------
export type HomeVisitWindow = "MORNING" | "AFTERNOON" | "EVENING";
export type MyHomeVisit = {
  id: string;
  status: "REQUESTED" | "ASSIGNED" | "ON_THE_WAY" | "ARRIVED" | "TESTS_ADDED" | "COLLECTED" | "COMPLETED" | "CANCELLED" | "NO_SHOW";
  patientName: string;
  phone: string;
  address: string;
  city: string;
  pincode: string;
  preferredDate: string;
  preferredWindow: HomeVisitWindow;
  windowLabel: string;
  age?: number | null;
  gender?: string | null;
  concern?: string | null;
  // Expected arrival time, when the team has set one.
  eta?: string | null;
  phlebotomist: { id: string; name: string | null; phone: string } | null;
  orderId: string | null;
  orderNumber: string | null;
  cancelReason: string | null;
  createdAt: string;
};

export const homeVisitsApi = {
  create: (dto: {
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
    preferredWindow: HomeVisitWindow;
  }) => request<{ id: string }>("/home-collection-requests", authed({ method: "POST", body: JSON.stringify(dto) })),
  listMine: () => request<MyHomeVisit[]>("/home-collection-requests/me", authed()),
  cancel: (id: string) => request<MyHomeVisit>(`/home-collection-requests/${id}/cancel`, authed({ method: "POST", body: JSON.stringify({}) })),
};
