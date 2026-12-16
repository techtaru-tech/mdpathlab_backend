// What a payment receipt says — pure, so the money rules can be tested without a database or a PDF.

export type ReceiptItemType = 'PARAMETER' | 'PROFILE' | 'PACKAGE' | 'RADIOLOGY';

export type ReceiptOrder = {
  orderNumber: string;
  status: string;
  paymentStatus: string;
  paymentMethod: 'ONLINE' | 'COD';
  collectionType: 'HOME' | 'CENTER';
  createdAt: Date;
  scheduledDate: Date | null;
  subtotal: number;
  discount: number;
  collectionFee: number;
  printingCharge: number;
  walletAmountUsed: number;
  /** Charged through paymentMethod (after wallet). Tests added at the door are included. */
  total: number;
  /** Tests added at the door and confirmed by the patient — included in subtotal/total. */
  addOnTotal: number;
  razorpayPaymentId: string | null;
  collectedAmount: number | null;
  collectionPaymentMode: 'CASH' | 'UPI' | null;
  collectedAt: Date | null;
  refundedPaise: number;
  couponCode: string | null;
  slotLabel: string | null;
  /** Where the sample is collected: the home address, or the centre's name and address. */
  collectionPlace: string | null;
  account: { name: string | null; phone: string; email: string | null };
  items: {
    itemType: ReceiptItemType;
    itemName: string;
    mrp: number;
    price: number;
    /** Family member the line is for (null = the account holder). */
    patientName: string | null;
    addedAtCollection: boolean;
    /** A package's tests, for the "Includes:" line. */
    includes: string[];
  }[];
};

export type ReceiptPayment = { label: string; detail: string | null; amount: number; current: boolean };

export type PaymentKind = 'WALLET' | 'ONLINE' | 'COLLECTION' | 'PART';
export type PaymentMode = 'WALLET' | 'ONLINE' | 'CASH' | 'UPI';

/** One payment received on a booking — one receipt (PaymentReceipt row) each. */
export type OrderPayment = { kind: PaymentKind; mode: PaymentMode; amount: number; reference: string | null; paidAt: Date; receiptNumber?: string };

/** The stored receipt a PDF is for. */
export type ReceiptRecord = OrderPayment & { receiptNumber: string };

export type ReceiptStatusLabel = 'PAID' | 'PARTLY PAID' | 'PARTLY REFUNDED' | 'REFUNDED' | 'CANCELLED';

export type ReceiptData = {
  receiptNumber: string;
  orderNumber: string;
  /** When this receipt's payment was received. */
  receiptDate: Date;
  /** This receipt's payment. */
  thisPayment: { modeLabel: string; amount: number; reference: string | null };
  bookingDate: Date;
  visitDate: Date | null;
  slotLabel: string | null;
  collectionLabel: string;
  collectionPlace: string | null;
  account: ReceiptOrder['account'];
  lines: (ReceiptOrder['items'][number] & { typeLabel: string; patient: string })[];
  mrpTotal: number;
  /** MRP − price across the lines (the catalogue saving, before any coupon). */
  savings: number;
  subtotal: number;
  discount: number;
  couponCode: string | null;
  collectionFee: number;
  printingCharge: number;
  /** subtotal − discount + charges: the bill before wallet. */
  grandTotal: number;
  payments: ReceiptPayment[];
  /** Everything received on the booking so far, this receipt included. */
  totalPaid: number;
  balanceDue: number;
  refunded: number;
  statusLabel: ReceiptStatusLabel;
};

const TYPE_LABEL: Record<ReceiptItemType, string> = { PACKAGE: 'Package', PROFILE: 'Test', PARAMETER: 'Test', RADIOLOGY: 'Radiology' };

export const MODE_LABEL: Record<PaymentMode, string> = { WALLET: 'MD Path Labs wallet', ONLINE: 'Online (Razorpay)', CASH: 'Cash', UPI: 'UPI' };

type PaymentSource = Pick<
  ReceiptOrder,
  'status' | 'paymentMethod' | 'walletAmountUsed' | 'total' | 'addOnTotal' | 'razorpayPaymentId' | 'collectedAmount' | 'collectionPaymentMode' | 'collectedAt' | 'createdAt'
>;

/**
 * The payments received on a booking, one per kind. An online booking paid its total minus anything added at the door,
 * which is collected separately (collectedAmount); a pay-at-collection booking is collected in full (collectedAmount).
 * The wallet part is taken when the booking is placed. The SQL backfill in the payment_receipts migration follows
 * the same rules. `onlinePaidAt` is when the online payment was confirmed (the booking time for pay-first checkout).
 */
export function paymentsFromOrder(o: PaymentSource, onlinePaidAt: Date = o.createdAt): OrderPayment[] {
  const out: OrderPayment[] = [];
  if (o.walletAmountUsed > 0 && o.status !== 'PENDING_PAYMENT') {
    out.push({ kind: 'WALLET', mode: 'WALLET', amount: o.walletAmountUsed, reference: null, paidAt: o.createdAt });
  }
  const online = o.paymentMethod === 'ONLINE' && o.razorpayPaymentId ? o.total - o.addOnTotal : 0;
  if (online > 0) out.push({ kind: 'ONLINE', mode: 'ONLINE', amount: online, reference: o.razorpayPaymentId, paidAt: onlinePaidAt });
  if (o.collectedAmount && o.collectedAmount > 0 && o.collectionPaymentMode) {
    out.push({ kind: 'COLLECTION', mode: o.collectionPaymentMode, amount: o.collectedAmount, reference: null, paidAt: o.collectedAt ?? new Date() });
  }
  return out;
}

const PAYMENT_ORDER: Record<PaymentKind, number> = { WALLET: 0, ONLINE: 1, COLLECTION: 2, PART: 2 };

function paymentLabel(p: OrderPayment, collectionType: ReceiptOrder['collectionType']): string {
  if (p.kind === 'WALLET') return 'Paid from MD Path Labs wallet';
  if (p.kind === 'ONLINE') return 'Paid online (Razorpay)';
  if (p.kind === 'PART') return `Part payment ${collectionType === 'HOME' ? 'at home collection' : 'at the centre'} (${p.mode === 'UPI' ? 'UPI' : 'cash'})`;
  return `Paid ${collectionType === 'HOME' ? 'at home collection' : 'at the centre'} (${p.mode === 'UPI' ? 'UPI' : 'cash'})`;
}

/**
 * The receipt for one payment (`receipt`), on the booking's full bill: every test, the charges, and every payment
 * received on the booking so far, with this one marked.
 */
export function buildReceipt(o: ReceiptOrder, receipt: ReceiptRecord, stored: OrderPayment[] = []): ReceiptData {
  const grandTotal = o.total + o.walletAmountUsed;

  // The stored receipts are the record; the booking's fields fill in any payment not stored yet.
  // WALLET / ONLINE / COLLECTION are one per booking; PART (instalments at the centre) can be many. A booking paid in
  // parts has no COLLECTION payment: its parts are the collection.
  const parts = new Map<string, OrderPayment>();
  for (const p of stored) if (p.kind === 'PART') parts.set(p.receiptNumber ?? `${p.paidAt.getTime()}-${p.amount}`, p);
  if (receipt.kind === 'PART') parts.set(receipt.receiptNumber, receipt);
  const byKind = new Map<PaymentKind, OrderPayment>();
  for (const p of paymentsFromOrder(o)) if (!(p.kind === 'COLLECTION' && parts.size)) byKind.set(p.kind, p);
  for (const p of stored) if (p.kind !== 'PART') byKind.set(p.kind, p);
  if (receipt.kind !== 'PART') byKind.set(receipt.kind, receipt);
  const payments: ReceiptPayment[] = [...byKind.values(), ...parts.values()]
    .sort((a, b) => PAYMENT_ORDER[a.kind] - PAYMENT_ORDER[b.kind] || a.paidAt.getTime() - b.paidAt.getTime())
    .map((p) => ({
      label: paymentLabel(p, o.collectionType),
      detail: [formatDateTime(p.paidAt), p.receiptNumber && p.kind === 'PART' ? p.receiptNumber : null, p.reference ? `ID ${p.reference}` : null]
        .filter(Boolean)
        .join('  ·  '),
      amount: p.amount,
      current: p.kind === 'PART' ? p.receiptNumber === receipt.receiptNumber : p.kind === receipt.kind,
    }));
  const totalPaid = payments.reduce((s, p) => s + p.amount, 0);
  const balanceDue = Math.max(0, grandTotal - totalPaid);
  const refunded = Math.round(o.refundedPaise / 100);
  const statusLabel: ReceiptStatusLabel =
    o.paymentStatus === 'REFUNDED'
      ? 'REFUNDED'
      : o.paymentStatus === 'PARTIALLY_REFUNDED' || refunded > 0
        ? 'PARTLY REFUNDED'
        : o.status === 'CANCELLED'
          ? 'CANCELLED'
          : balanceDue > 0
            ? 'PARTLY PAID'
            : 'PAID';

  const lines = o.items.map((i) => ({
    ...i,
    typeLabel: TYPE_LABEL[i.itemType] ?? 'Test',
    patient: i.patientName ?? o.account.name ?? 'Self',
  }));
  const mrpTotal = lines.reduce((s, l) => s + Math.max(l.mrp, l.price), 0);
  const priceTotal = lines.reduce((s, l) => s + l.price, 0);

  return {
    receiptNumber: receipt.receiptNumber,
    orderNumber: o.orderNumber,
    receiptDate: receipt.paidAt,
    thisPayment: { modeLabel: MODE_LABEL[receipt.mode], amount: receipt.amount, reference: receipt.reference },
    bookingDate: o.createdAt,
    visitDate: o.scheduledDate,
    slotLabel: o.slotLabel,
    collectionLabel: o.collectionType === 'HOME' ? 'Home sample collection' : 'Centre visit',
    collectionPlace: o.collectionPlace,
    account: o.account,
    lines,
    mrpTotal,
    savings: Math.max(0, mrpTotal - priceTotal),
    subtotal: o.subtotal,
    discount: o.discount,
    couponCode: o.couponCode,
    collectionFee: o.collectionFee,
    printingCharge: o.printingCharge,
    grandTotal,
    payments,
    totalPaid,
    balanceDue,
    refunded,
    statusLabel,
  };
}

export function formatDate(d: Date): string {
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
}

export function formatDateTime(d: Date): string {
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
}

/** Rs. 1,23,456 — Indian digit grouping. The PDF's standard fonts have no Rupee sign. */
export function rupees(n: number): string {
  return `Rs. ${Math.round(n).toLocaleString('en-IN')}`;
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function belowHundred(n: number): string {
  if (n < 20) return ONES[n]!;
  return `${TENS[Math.floor(n / 10)]}${n % 10 ? ' ' + ONES[n % 10] : ''}`;
}

function belowThousand(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  return [h ? `${ONES[h]} Hundred` : '', rest ? belowHundred(rest) : ''].filter(Boolean).join(' ');
}

/** "Rupees One Thousand Two Hundred Only" — Indian system (thousand, lakh, crore). */
export function amountInWords(amount: number): string {
  let n = Math.round(Math.abs(amount));
  if (n === 0) return 'Rupees Zero Only';
  const parts: string[] = [];
  const crore = Math.floor(n / 10_000_000);
  n %= 10_000_000;
  const lakh = Math.floor(n / 100_000);
  n %= 100_000;
  const thousand = Math.floor(n / 1000);
  n %= 1000;
  if (crore) parts.push(`${belowThousand(crore)} Crore`);
  if (lakh) parts.push(`${belowHundred(lakh)} Lakh`);
  if (thousand) parts.push(`${belowHundred(thousand)} Thousand`);
  if (n) parts.push(belowThousand(n));
  return `Rupees ${parts.join(' ')} Only`;
}
