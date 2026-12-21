/**
 * Demo data for the App Store / Play Store review accounts (the fixed-OTP numbers). Writes straight to the DB, so no
 * SMS, email, WhatsApp or push goes out. Safe to run again: it removes its own earlier demo bookings first.
 *
 *   npx tsx scripts/seed-store-review-demo.ts            # dry run, shows what it would do
 *   npx tsx scripts/seed-store-review-demo.ts --apply
 *
 * Required env: DEMO_PATIENT_PHONE and DEMO_PHLEBO_PHONE (the fixed-OTP review accounts), e.g.
 *   DEMO_PATIENT_PHONE=<patient> DEMO_PHLEBO_PHONE=<phlebo> npx tsx scripts/seed-store-review-demo.ts --apply
 * Run from the backend folder (the report PDF goes to ./uploads/reports/).
 */
import 'dotenv/config';
import { mkdirSync, createWriteStream } from 'fs';
import { join } from 'path';
import PDFDocument from 'pdfkit';
import { PrismaClient, type CartItemType } from '@prisma/client';

const prisma = new PrismaClient();
const APPLY = process.argv.includes('--apply');
const PATIENT_PHONE = process.env.DEMO_PATIENT_PHONE ?? '';
const PHLEBO_PHONE = process.env.DEMO_PHLEBO_PHONE ?? '';
if (!PATIENT_PHONE || !PHLEBO_PHONE) throw new Error('Set DEMO_PATIENT_PHONE and DEMO_PHLEBO_PHONE');
const PREFIX = 'MDP-DEMO-';

const day = (offset: number) => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + offset);
  return d;
};
const at = (offset: number, hour: number) => new Date(day(offset).getTime() + (hour - 5.5) * 3600_000);

function writeReportPdf(path: string, patient: string, orderNumber: string, rows: [string, string, string, string][]) {
  return new Promise<void>((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const out = createWriteStream(path);
    doc.pipe(out);
    doc.fontSize(20).fillColor('#265464').text('MD PATH LAB', { align: 'center' });
    doc.fontSize(10).fillColor('#555').text('Laboratory Report (sample report for demo account)', { align: 'center' }).moveDown(1.5);
    doc.fillColor('#000').fontSize(11);
    doc.text(`Patient: ${patient}`).text(`Booking: ${orderNumber}`).text(`Report date: ${day(-3).toDateString()}`).moveDown();
    doc.fontSize(12).text('Complete Blood Count & Lipid Profile', { underline: true }).moveDown(0.5);
    const x = [50, 250, 350, 430];
    doc.fontSize(10).text('Test', x[0], doc.y, { continued: false });
    let y = doc.y - 12;
    ['Result', 'Unit', 'Reference range'].forEach((h, i) => doc.text(h, x[i + 1], y));
    doc.moveDown(0.5);
    for (const r of rows) {
      y = doc.y;
      r.forEach((c, i) => doc.text(c, x[i], y));
      doc.moveDown(0.3);
    }
    doc.moveDown(2).fontSize(9).fillColor('#777').text('This is a sample report created for app review. Not a medical document.', 50);
    doc.end();
    out.on('finish', resolve).on('error', reject);
  });
}

async function main() {
  const user = await prisma.user.findUnique({ where: { phone: PATIENT_PHONE } });
  if (!user) throw new Error(`No user with phone ${PATIENT_PHONE}`);
  const phleboUser = await prisma.user.findUnique({ where: { phone: PHLEBO_PHONE }, include: { phlebotomist: true } });
  const phlebo = phleboUser?.phlebotomist;
  if (!phlebo) throw new Error(`No phlebotomist with phone ${PHLEBO_PHONE}`);
  const lab = phlebo.labId ? await prisma.lab.findUnique({ where: { id: phlebo.labId } }) : await prisma.lab.findFirst();
  if (!lab) throw new Error('No lab found for the phlebotomist');
  const slot = await prisma.slot.findFirst({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } });

  const pick = async (names: string[]) => {
    for (const n of names) {
      const p = await prisma.profile.findFirst({ where: { status: 'ACTIVE', name: { contains: n, mode: 'insensitive' } } });
      if (p) return { itemType: 'PROFILE' as CartItemType, itemId: p.id, itemName: p.name, mrp: p.mrp, price: p.price };
    }
    return null;
  };
  const pickPkg = async () => {
    const p = await prisma.package.findFirst({ where: { status: 'ACTIVE' }, orderBy: { price: 'asc' } });
    return p ? { itemType: 'PACKAGE' as CartItemType, itemId: p.id, itemName: p.name, mrp: p.mrp, price: p.price } : null;
  };
  const cbc = await pick(['CBC', 'Complete Blood']);
  const lipid = await pick(['Lipid Profile']);
  const thyroid = await pick(['Thyroid', 'TSH']);
  const sugar = await pick(['HbA1c', 'Blood Sugar']);
  const pkg = await pickPkg();
  const items = [cbc, lipid, thyroid, sugar, pkg].filter(Boolean);
  if (items.length < 3) throw new Error('Not enough active tests to build demo bookings');

  console.log(`patient ${user.name} (${user.id}) · phlebo ${phleboUser!.name} (${phlebo.id}) · lab ${lab.name} · slot ${slot?.label ?? '-'}`);
  console.log('tests:', items.map((i) => `${i!.itemName} ₹${i!.price}`).join(' | '));
  const old = await prisma.order.findMany({ where: { userId: user.id, orderNumber: { startsWith: PREFIX } }, select: { id: true } });
  console.log(`existing demo bookings to replace: ${old.length}`);
  if (!APPLY) return console.log('Dry run. Add --apply to write.');

  // ---- clean up an earlier run (only our own demo rows)
  if (old.length) {
    const ids = old.map((o) => o.id);
    await prisma.paymentReceipt.deleteMany({ where: { orderId: { in: ids } } });
    await prisma.order.deleteMany({ where: { id: { in: ids } } });
  }

  // ---- profile bits
  const addrHome =
    (await prisma.address.findFirst({ where: { userId: user.id, label: 'Home', deletedAt: null, line1: { contains: 'Mansarovar' } } })) ??
    (await prisma.address.create({
      data: { userId: user.id, label: 'Home', houseNo: '24', line1: 'Shipra Path, Mansarovar', landmark: 'Near City Park', city: 'Jaipur', state: 'Rajasthan', pincode: '302020', isDefault: true, receiverName: user.name ?? 'Test User', receiverPhone: PATIENT_PHONE },
    }));
  if (!(await prisma.address.findFirst({ where: { userId: user.id, label: 'Office', deletedAt: null } }))) {
    await prisma.address.create({ data: { userId: user.id, label: 'Office', houseNo: '3rd Floor, Tower B', line1: 'Malviya Nagar', city: 'Jaipur', state: 'Rajasthan', pincode: '302017' } });
  }
  const fam = async (name: string, relation: string, gender: 'MALE' | 'FEMALE', age: number) =>
    (await prisma.familyMember.findFirst({ where: { userId: user.id, name } })) ??
    prisma.familyMember.create({ data: { userId: user.id, name, relation, gender, age, dob: new Date(Date.UTC(new Date().getUTCFullYear() - age, 5, 15)) } });
  const mother = await fam('Sunita Sharma', 'Mother', 'FEMALE', 52);
  await fam('Rohan Sharma', 'Brother', 'MALE', 24);

  // ---- bookings
  let n = 0;
  const make = async (o: {
    status: 'CONFIRMED' | 'PHLEBOTOMIST_ASSIGNED' | 'SAMPLE_COLLECTED' | 'REPORT_READY';
    dayOffset: number;
    lines: NonNullable<(typeof items)[number]>[];
    paid: boolean;
    assignment?: 'PENDING' | 'ACCEPTED';
    forMember?: string;
  }) => {
    const subtotal = o.lines.reduce((s, l) => s + l.price, 0);
    const orderNumber = `${PREFIX}${String(++n).padStart(4, '0')}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
    const withPhlebo = o.status !== 'CONFIRMED';
    const collected = o.status === 'SAMPLE_COLLECTED' || o.status === 'REPORT_READY';
    const order = await prisma.order.create({
      data: {
        orderNumber,
        userId: user.id,
        status: o.status,
        paymentStatus: o.paid ? 'PAID' : 'PENDING',
        paymentMethod: o.paid ? 'ONLINE' : 'COD',
        collectionType: 'HOME',
        addressId: addrHome.id,
        slotId: slot?.id,
        scheduledDate: day(o.dayOffset),
        subtotal,
        total: subtotal,
        labId: lab.id,
        phlebotomistId: withPhlebo ? phlebo.id : null,
        assignmentStatus: withPhlebo ? (o.assignment ?? 'ACCEPTED') : null,
        collectedAt: collected ? at(o.dayOffset, 8) : null,
        collectedAmount: collected ? (o.paid ? 0 : subtotal) : null,
        collectionPaymentMode: collected && !o.paid ? 'CASH' : null,
        collectionOtpVerifiedAt: collected ? at(o.dayOffset, 8) : null,
        sampleReceivedAt: o.status === 'REPORT_READY' ? at(o.dayOffset, 11) : null,
        createdAt: at(o.dayOffset - 1, 18),
        items: { create: o.lines.map((l) => ({ ...l, familyMemberId: o.forMember ?? null })) },
      },
    });
    const log = ['CONFIRMED', 'PHLEBOTOMIST_ASSIGNED', 'SAMPLE_COLLECTED', 'IN_LAB', 'REPORT_READY'];
    for (const [i, s] of log.slice(0, log.indexOf(o.status) + 1).entries()) {
      await prisma.orderStatusLog.create({ data: { orderId: order.id, status: s as never, note: 'Demo booking', changedBy: 'demo-seed', createdAt: at(o.dayOffset - 1, 18 + i) } });
    }
    if (o.paid || collected) {
      await prisma.paymentReceipt.create({
        data: { orderId: order.id, userId: user.id, kind: o.paid ? 'ONLINE' : 'COLLECTION', mode: o.paid ? 'ONLINE' : 'CASH', amount: subtotal, paidAt: o.paid ? at(o.dayOffset - 1, 18) : at(o.dayOffset, 8), reference: o.paid ? 'demo_payment' : null },
      });
    }
    console.log(`  ${orderNumber}  ${o.status.padEnd(22)} ${day(o.dayOffset).toISOString().slice(0, 10)}  ₹${subtotal}  ${o.lines.map((l) => l.itemName).join(', ')}`);
    return order;
  };

  const [a, b, c, d] = [items[0]!, items[1] ?? items[0]!, items[2] ?? items[0]!, items[3] ?? items[1]!];
  await make({ status: 'PHLEBOTOMIST_ASSIGNED', dayOffset: 0, lines: [a, b], paid: false, assignment: 'ACCEPTED' });
  await make({ status: 'PHLEBOTOMIST_ASSIGNED', dayOffset: 1, lines: [c], paid: true, assignment: 'PENDING', forMember: mother.id });
  await make({ status: 'CONFIRMED', dayOffset: 3, lines: [items[4] ?? d], paid: true });
  await make({ status: 'SAMPLE_COLLECTED', dayOffset: -1, lines: [d], paid: true });
  const done = await make({ status: 'REPORT_READY', dayOffset: -5, lines: [a, b], paid: true });

  // ---- report PDF for the completed booking
  const dir = join(process.cwd(), 'uploads', 'reports');
  mkdirSync(dir, { recursive: true });
  const file = `demo-report-${done.id}.pdf`;
  await writeReportPdf(join(dir, file), user.name ?? 'Test User', done.orderNumber, [
    ['Haemoglobin', '14.2', 'g/dL', '13.0 - 17.0'],
    ['Total WBC count', '7,400', '/cumm', '4,000 - 11,000'],
    ['Platelet count', '2.6', 'lakh/cumm', '1.5 - 4.1'],
    ['Total cholesterol', '182', 'mg/dL', '< 200'],
    ['HDL cholesterol', '48', 'mg/dL', '> 40'],
    ['LDL cholesterol', '108', 'mg/dL', '< 130'],
    ['Triglycerides', '132', 'mg/dL', '< 150'],
  ]);
  await prisma.report.create({ data: { orderId: done.id, title: 'CBC & Lipid Profile', fileUrl: `/uploads/reports/${file}`, status: 'APPROVED', uploadedBy: 'demo-seed', approvedAt: at(-3, 17) } });
  console.log(`  report: uploads/reports/${file}`);
  console.log('Done.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
