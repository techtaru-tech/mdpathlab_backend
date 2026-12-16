import { amountInWords, buildReceipt, paymentsFromOrder, type ReceiptOrder, type ReceiptRecord } from './receipt-data';
import { renderReceiptPdf } from './receipt-pdf';
import { dueOf, ReceiptsService } from './receipts.service';
import { toWhatsappNumber } from './whatsapp-cloud';

function order(over: Partial<ReceiptOrder> = {}): ReceiptOrder {
  return {
    orderNumber: 'MDP-1001',
    status: 'REPORT_READY',
    paymentStatus: 'PAID',
    paymentMethod: 'COD',
    collectionType: 'HOME',
    createdAt: new Date('2026-12-10T05:00:00Z'),
    scheduledDate: new Date('2026-12-11T00:00:00Z'),
    subtotal: 1500,
    discount: 100,
    collectionFee: 60,
    printingCharge: 0,
    walletAmountUsed: 0,
    total: 1460,
    addOnTotal: 0,
    razorpayPaymentId: null,
    collectedAmount: 1460,
    collectionPaymentMode: 'CASH',
    collectedAt: new Date('2026-12-11T03:00:00Z'),
    refundedPaise: 0,
    couponCode: 'SAVE100',
    slotLabel: '7:00 AM - 8:00 AM',
    collectionPlace: '12, MG Road, Kanpur - 208001',
    account: { name: 'Ravi Kumar', phone: '9876543210', email: 'ravi@example.com' },
    items: [
      { itemType: 'PACKAGE', itemName: 'Full Body Checkup', mrp: 2000, price: 1200, patientName: null, addedAtCollection: false, includes: ['CBC', 'Lipid Profile', 'Thyroid Profile'] },
      { itemType: 'PROFILE', itemName: 'Vitamin D', mrp: 300, price: 300, patientName: 'Sita Kumar', addedAtCollection: false, includes: [] },
    ],
    ...over,
  };
}

const cash: ReceiptRecord = { receiptNumber: 'MDR-000010', kind: 'COLLECTION', mode: 'CASH', amount: 1460, reference: null, paidAt: new Date('2026-12-11T03:00:00Z') };

describe('payments on a booking', () => {
  it('pay at collection: one cash payment', () => {
    expect(paymentsFromOrder(order())).toEqual([{ kind: 'COLLECTION', mode: 'CASH', amount: 1460, reference: null, paidAt: new Date('2026-12-11T03:00:00Z') }]);
  });

  it('online with wallet, then a test added at the door and paid by UPI: three payments', () => {
    // Booked for 1000: 200 from wallet, 800 online. Then a 300 add-on (subtotal/total go up by 300), collected by UPI.
    const o = order({ paymentMethod: 'ONLINE', walletAmountUsed: 200, total: 1100, addOnTotal: 300, razorpayPaymentId: 'pay_1', collectedAmount: 300, collectionPaymentMode: 'UPI' });
    expect(paymentsFromOrder(o).map((p) => [p.kind, p.mode, p.amount, p.reference])).toEqual([
      ['WALLET', 'WALLET', 200, null],
      ['ONLINE', 'ONLINE', 800, 'pay_1'],
      ['COLLECTION', 'UPI', 300, null],
    ]);
  });

  it('pay at collection with part from the wallet: the wallet part is a payment at booking, the rest is not paid yet', () => {
    const o = order({ walletAmountUsed: 300, total: 1160, collectedAmount: null, collectionPaymentMode: null, collectedAt: null, status: 'CONFIRMED', paymentStatus: 'PENDING' });
    expect(paymentsFromOrder(o).map((p) => [p.kind, p.amount])).toEqual([['WALLET', 300]]);
  });

  it('nothing is a payment while the online payment is pending', () => {
    expect(paymentsFromOrder(order({ status: 'PENDING_PAYMENT', paymentStatus: 'PENDING', paymentMethod: 'ONLINE', walletAmountUsed: 100, collectedAmount: null, collectionPaymentMode: null }))).toEqual([]);
  });
});

describe('receipt contents', () => {
  it('cash at collection: number, date and mode of this payment, the bill and savings', () => {
    const r = buildReceipt(order(), cash);
    expect(r.receiptNumber).toBe('MDR-000010');
    expect(r.receiptDate).toEqual(cash.paidAt);
    expect(r.thisPayment).toEqual({ modeLabel: 'Cash', amount: 1460, reference: null });
    expect(r.grandTotal).toBe(1460);
    expect(r.mrpTotal).toBe(2300);
    expect(r.savings).toBe(800);
    expect(r.payments).toEqual([expect.objectContaining({ label: 'Paid at home collection (cash)', amount: 1460, current: true })]);
    expect(r.totalPaid).toBe(1460);
    expect(r.balanceDue).toBe(0);
    expect(r.statusLabel).toBe('PAID');
    expect(r.lines.map((l) => [l.typeLabel, l.patient])).toEqual([
      ['Package', 'Ravi Kumar'],
      ['Test', 'Sita Kumar'],
    ]);
  });

  it('the receipt for one of several payments marks it, and shows everything paid on the booking', () => {
    const o = order({ paymentMethod: 'ONLINE', subtotal: 1300, discount: 0, collectionFee: 0, walletAmountUsed: 200, total: 1100, addOnTotal: 300, razorpayPaymentId: 'pay_1', collectedAmount: 300, collectionPaymentMode: 'UPI' });
    const online: ReceiptRecord = { receiptNumber: 'MDR-000002', kind: 'ONLINE', mode: 'ONLINE', amount: 800, reference: 'pay_1', paidAt: new Date('2026-12-10T05:00:00Z') };
    const r = buildReceipt(o, online);
    expect(r.payments.map((p) => [p.label, p.amount, p.current])).toEqual([
      ['Paid from MD Path Labs wallet', 200, false],
      ['Paid online (Razorpay)', 800, true],
      ['Paid at home collection (UPI)', 300, false],
    ]);
    expect(r.payments[1]!.detail).toContain('ID pay_1');
    expect(r.thisPayment.amount).toBe(800);
    expect(r.totalPaid).toBe(1300);
    expect(r.balanceDue).toBe(0);
  });

  it('payment status: balance due, cancelled, refunded', () => {
    const walletPart: ReceiptRecord = { receiptNumber: 'MDR-1', kind: 'WALLET', mode: 'WALLET', amount: 300, reference: null, paidAt: new Date() };
    const pending = order({ walletAmountUsed: 300, total: 1160, collectedAmount: null, collectionPaymentMode: null, collectedAt: null, status: 'CONFIRMED', paymentStatus: 'PENDING' });
    expect(buildReceipt(pending, walletPart)).toMatchObject({ statusLabel: 'PARTLY PAID', balanceDue: 1160, totalPaid: 300 });
    expect(buildReceipt(order({ status: 'CANCELLED' }), cash).statusLabel).toBe('CANCELLED');
    expect(buildReceipt(order({ status: 'CANCELLED', paymentStatus: 'REFUNDED' }), cash).statusLabel).toBe('REFUNDED');
  });

  it('amount in words (Indian system)', () => {
    expect(amountInWords(1460)).toBe('Rupees One Thousand Four Hundred Sixty Only');
    expect(amountInWords(125000)).toBe('Rupees One Lakh Twenty Five Thousand Only');
    expect(amountInWords(99)).toBe('Rupees Ninety Nine Only');
  });

  it('WhatsApp number gets the country code', () => {
    expect(toWhatsappNumber('9876543210')).toBe('919876543210');
    expect(toWhatsappNumber('+91 98765 43210')).toBe('919876543210');
    expect(toWhatsappNumber('12345')).toBeNull();
  });
});

describe('receipt PDF', () => {
  it('renders a PDF, including a long list that runs onto a second page', async () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ itemType: 'PROFILE' as const, itemName: `Test number ${i + 1}`, mrp: 500, price: 400, patientName: null, addedAtCollection: i === 39, includes: [] }));
    const pdf = await renderReceiptPdf(buildReceipt(order({ items: many }), cash), { name: 'MD Path Lab', legalName: 'A unit of X', address: '1 Road, Kanpur', phone: '9000000000', email: 'info@example.com' });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect((pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });
});

describe('ReceiptsService', () => {
  const stored = { id: 'r1', receiptNumber: 'MDR-000007', orderId: 'o1', userId: 'u1', kind: 'COLLECTION', mode: 'CASH', amount: 500, reference: null, paidAt: new Date(), createdAt: new Date() };
  const baseOrder = {
    id: 'o1',
    userId: 'u1',
    orderNumber: 'MDP-1001',
    status: 'REPORT_READY',
    paymentStatus: 'PAID',
    paymentMethod: 'COD',
    collectionType: 'HOME',
    createdAt: new Date(),
    scheduledDate: null,
    subtotal: 500,
    discount: 0,
    collectionFee: 0,
    printingCharge: 0,
    walletAmountUsed: 0,
    total: 500,
    addOnTotal: 0,
    razorpayPaymentId: null,
    collectedAmount: 500 as number | null,
    collectionPaymentMode: 'CASH' as string | null,
    collectedAt: new Date() as Date | null,
    refundedPaise: 0,
    coupon: null,
    slot: null,
    address: null,
    collectionCenter: null,
    user: { name: 'Ravi', phone: '9876543210', email: 'ravi@example.com' },
    items: [{ itemType: 'PROFILE', itemId: 'p1', itemName: 'CBC', mrp: 400, price: 500, addOnId: null, familyMember: null }],
    paymentReceipts: [] as unknown[],
  };

  function setup(settings: Record<string, unknown> = {}, orderOver: Partial<typeof baseOrder> = {}) {
    const dbOrder = { ...baseOrder, ...orderOver };
    const prisma = {
      order: { findUnique: jest.fn().mockResolvedValue(dbOrder), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      orderStatusLog: { create: jest.fn() },
      package: { findMany: jest.fn().mockResolvedValue([]) },
      collectionUpiQr: { findFirst: jest.fn().mockResolvedValue(null) },
      paymentReceipt: { create: jest.fn().mockResolvedValue(stored), findUnique: jest.fn().mockResolvedValue(stored) },
      receiptDelivery: { create: jest.fn(({ data }: { data: Record<string, unknown> }) => Promise.resolve(data)) },
    };
    const site = {
      address: null,
      phone: null,
      email: null,
      emailReceiptEnabled: true,
      smsReceiptEnabled: false,
      whatsappReceiptEnabled: true,
      whatsappPhoneNumberId: '123456',
      whatsappAccessToken: 'tok',
      whatsappReceiptTemplate: 'payment_receipt',
      whatsappTemplateLanguage: 'en',
      ...settings,
    };
    const mail = { sendPaymentReceipt: jest.fn().mockResolvedValue({ status: 'SENT', to: 'ravi@example.com' }) };
    const sms = { sendPaymentReceipt: jest.fn().mockResolvedValue(undefined) };
    const service = new ReceiptsService(prisma as never, { getOrCreate: jest.fn().mockResolvedValue(site) } as never, mail as never, sms as never);
    return { prisma, service, mail, sms };
  }

  const okWhatsapp = () =>
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'media1' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ messages: [{ id: 'wamid.1' }] }), { status: 200 }));

  afterEach(() => jest.restoreAllMocks());

  it('a payment gets a numbered receipt, sent on each channel switched on: email with the PDF, WhatsApp with the PDF', async () => {
    const { prisma, service, mail, sms } = setup();
    const fetchSpy = okWhatsapp();
    await service.onPaymentReceived('o1');

    expect(prisma.paymentReceipt.create).toHaveBeenCalledWith({ data: expect.objectContaining({ orderId: 'o1', userId: 'u1', kind: 'COLLECTION', mode: 'CASH', amount: 500 }) });
    const [userId, emailData, attachment] = mail.sendPaymentReceipt.mock.calls[0];
    expect(userId).toBe('u1');
    expect(emailData).toMatchObject({ receiptNumber: 'MDR-000007', orderNumber: 'MDP-1001', mode: 'Cash', amount: 500 });
    expect(attachment.filename).toBe('MDPathLab-Receipt-MDR-000007.pdf');
    expect(attachment.content.subarray(0, 5).toString()).toBe('%PDF-');
    expect(sms.sendPaymentReceipt).not.toHaveBeenCalled(); // SMS is off

    expect(String(fetchSpy.mock.calls[0]![0])).toContain('/123456/media');
    const body = JSON.parse(String((fetchSpy.mock.calls[1]![1] as RequestInit).body));
    expect(body.to).toBe('919876543210');
    expect(body.template.name).toBe('payment_receipt');
    expect(body.template.components[0].parameters[0].document).toEqual({ id: 'media1', filename: 'MDPathLab-Receipt-MDR-000007.pdf' });
    expect(body.template.components[1].parameters.map((p: { text: string }) => p.text)).toEqual(['Ravi', 'MDP-1001', '₹500']);

    const deliveries = prisma.receiptDelivery.create.mock.calls.map((c) => c[0].data);
    expect(deliveries.map((d) => [d.channel, d.status, d.sentBy])).toEqual([
      ['EMAIL', 'SENT', 'SYSTEM'],
      ['WHATSAPP', 'SENT', 'SYSTEM'],
    ]);
  });

  it('a payment that already has its receipt is not recorded or sent again', async () => {
    const { prisma, service, mail } = setup({}, { paymentReceipts: [{ kind: 'COLLECTION' }] });
    const fetchSpy = jest.spyOn(global, 'fetch');
    await service.onPaymentReceived('o1');
    expect(prisma.paymentReceipt.create).not.toHaveBeenCalled();
    expect(mail.sendPaymentReceipt).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('two triggers at once: the one that loses the insert sends nothing', async () => {
    const { prisma, service, mail } = setup();
    const { Prisma } = jest.requireActual('@prisma/client');
    prisma.paymentReceipt.create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' }));
    await service.onPaymentReceived('o1');
    expect(mail.sendPaymentReceipt).not.toHaveBeenCalled();
  });

  it('a WhatsApp or SMS error is recorded as FAILED with the reason, never thrown', async () => {
    const { prisma, service, sms } = setup({ emailReceiptEnabled: false, smsReceiptEnabled: true });
    sms.sendPaymentReceipt.mockRejectedValueOnce(new Error('The receipt SMS template is not registered yet'));
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: 190, message: 'Invalid OAuth access token' } }), { status: 401 }));
    await expect(service.onPaymentReceived('o1')).resolves.toBeUndefined();
    const deliveries = prisma.receiptDelivery.create.mock.calls.map((c) => c[0].data);
    expect(deliveries).toEqual([
      expect.objectContaining({ channel: 'SMS', status: 'FAILED', error: 'The receipt SMS template is not registered yet' }),
      expect.objectContaining({ channel: 'WHATSAPP', status: 'FAILED', error: expect.stringContaining('Invalid OAuth access token') }),
    ]);
  });

  it('admin resend goes out on the chosen channel even when automatic sending is off', async () => {
    const { prisma, service, sms } = setup({ smsReceiptEnabled: false });
    const out = await service.resend('r1', 'SMS', 'admin@lab.in');
    expect(sms.sendPaymentReceipt).toHaveBeenCalledWith('9876543210', { amount: 500, orderNumber: 'MDP-1001', receiptNumber: 'MDR-000007' });
    expect(out).toMatchObject({ channel: 'SMS', status: 'SENT', sentBy: 'admin@lab.in' });
    expect(prisma.receiptDelivery.create).toHaveBeenCalledTimes(1);
  });

  it('a patient cannot open another patient\'s receipt', async () => {
    const { service } = setup();
    await expect(service.pdfForPatient('someone-else', 'r1')).rejects.toThrow('Receipt not found');
  });

  it('admin records cash taken at the centre: the full amount due, then the receipt goes out', async () => {
    // Read once unpaid (the check), then as paid after the update.
    const { prisma, service, mail } = setup({}, { collectionType: 'CENTER', status: 'CONFIRMED' });
    prisma.order.findUnique.mockResolvedValueOnce({ ...baseOrder, collectionType: 'CENTER', status: 'CONFIRMED', paymentStatus: 'PENDING', collectedAmount: null, collectionPaymentMode: null, collectedAt: null });
    jest.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify({}), { status: 500 }));
    const out = await service.recordCollection('o1', 'CASH', 'admin@lab.in');
    expect(out).toMatchObject({ amount: 500, mode: 'CASH' });
    expect(prisma.order.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ collectedAmount: null }), data: expect.objectContaining({ collectedAmount: 500, collectionPaymentMode: 'CASH', paymentStatus: 'PAID' }) }),
    );
    expect(prisma.orderStatusLog.create.mock.calls[0][0].data.note).toBe('₹500 received at the centre (cash) — recorded by admin');
    expect(mail.sendPaymentReceipt).toHaveBeenCalled();
  });

  it('admin cannot record a payment twice, or on a cancelled booking', async () => {
    await expect(setup().service.recordCollection('o1', 'CASH', 'a')).rejects.toThrow('Payment has already been recorded');
    await expect(setup({}, { status: 'CANCELLED', collectedAmount: null, collectionPaymentMode: null }).service.recordCollection('o1', 'UPI', 'a')).rejects.toThrow('cancelled');
  });
});

describe('part payments at the centre', () => {
  const p1: ReceiptRecord = { receiptNumber: 'MDR-000020', kind: 'PART', mode: 'CASH', amount: 700, reference: null, paidAt: new Date('2026-12-11T03:00:00Z') };
  const p2: ReceiptRecord = { receiptNumber: 'MDR-000021', kind: 'PART', mode: 'UPI', amount: 760, reference: null, paidAt: new Date('2026-12-12T09:00:00Z') };
  const centre = (over: Partial<ReceiptOrder> = {}) => order({ collectionType: 'CENTER', ...over });

  it('first half: this part marked, the rest shown as due', () => {
    const r = buildReceipt(centre({ paymentStatus: 'PENDING', collectedAmount: null, collectionPaymentMode: null, collectedAt: null }), p1, [p1]);
    expect(r.payments).toEqual([expect.objectContaining({ label: 'Part payment at the centre (cash)', amount: 700, current: true })]);
    expect(r).toMatchObject({ totalPaid: 700, balanceDue: 760, statusLabel: 'PARTLY PAID' });
  });

  it('second half: both parts listed in order, no separate collection line, fully paid', () => {
    const r = buildReceipt(centre({ collectionPaymentMode: 'UPI' }), p2, [p1, p2]);
    expect(r.payments.map((p) => [p.amount, p.current])).toEqual([[700, false], [760, true]]);
    expect(r).toMatchObject({ totalPaid: 1460, balanceDue: 0, statusLabel: 'PAID' });
  });

  it('due: what to collect minus the parts, nothing once settled', () => {
    const base = { paymentMethod: 'COD', total: 1460, addOnTotal: 0, collectedAmount: null, collectionPaymentMode: null };
    expect(dueOf({ ...base, paymentReceipts: [{ amount: 700 }] })).toEqual({ toCollect: 1460, paidInParts: 700, due: 760 });
    expect(dueOf({ ...base, paymentMethod: 'ONLINE', addOnTotal: 200 })).toEqual({ toCollect: 200, paidInParts: 0, due: 200 });
    expect(dueOf({ ...base, collectedAmount: 1460, collectionPaymentMode: 'CASH' }).due).toBe(0);
  });
});
