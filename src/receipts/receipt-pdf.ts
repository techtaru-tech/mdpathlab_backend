import { existsSync } from 'fs';
import { join } from 'path';
import PDFDocument from 'pdfkit';
import { amountInWords, formatDate, rupees, type ReceiptData } from './receipt-data.js';

// MD Path Lab brand — the same colours as the MOU document (web/src/styles.css --primary / --primary-deep / --secondary).
const TEAL = '#38768C';
const TEAL_DEEP = '#265464';
const NAVY = '#2D2B6B';
const SOFT = '#EEF5F7';
const LINE = '#C9DCE2';
const INK = '#16232D';
const GREY = '#5F6A77';
const GREEN = '#1E7A43';
const RED = '#B42318';

const LOGO = join(process.cwd(), 'assets', 'brand', 'mdpathlab-logo.png');

export type ReceiptCompany = { name: string; legalName: string | null; address: string | null; phone: string | null; email: string | null };

// The PDF's standard fonts have no Rupee sign.
const t = (s: string | null | undefined) => (s ?? '').replace(/₹/g, 'Rs. ');

/** The payment receipt as an A4 PDF: logo header, patient and booking details, every test / package with its price,
 * the bill, how it was paid and the amount in words. */
export function renderReceiptPdf(d: ReceiptData, company: ReceiptCompany): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 40, bottom: 40, left: 44, right: 44 },
      bufferPages: true,
      info: { Title: `Payment receipt ${d.receiptNumber}`, Author: company.name },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const L = 44;
    const pageW = doc.page.width;
    const W = pageW - 88;
    const R = L + W;
    const bottomLimit = doc.page.height - 70;

    // ---------------------------------------------------------------- header
    doc.rect(0, 0, pageW, 7).fill(TEAL_DEEP);
    doc.rect(0, 7, pageW, 3).fill(NAVY);
    const headTop = 28;
    let textX = L;
    if (existsSync(LOGO)) {
      doc.image(LOGO, L, headTop, { width: 62, height: 62 });
      textX = L + 74;
    }
    doc.font('Helvetica-Bold').fontSize(19).fillColor(NAVY).text(company.name.toUpperCase(), textX, headTop + 2, { width: 250, characterSpacing: 0.4 });
    if (company.legalName) doc.font('Helvetica-Oblique').fontSize(8).fillColor(TEAL).text(company.legalName, textX, doc.y + 1, { width: 250 });
    doc.font('Helvetica').fontSize(8).fillColor(GREY);
    if (company.address) doc.text(t(company.address), textX, doc.y + 3, { width: 240 });
    const contact = [company.phone ? `Ph: ${company.phone}` : null, company.email].filter(Boolean).join('   |   ');
    if (contact) doc.text(contact, textX, doc.y + 1, { width: 240 });
    const headBottom = Math.max(doc.y, headTop + 62);

    // Receipt card (top right)
    const cardW = 176;
    const cardX = R - cardW;
    const cardH = 102;
    doc.roundedRect(cardX, headTop, cardW, cardH, 8).fill(SOFT);
    doc.roundedRect(cardX, headTop, 4, cardH, 2).fill(TEAL);
    doc.font('Helvetica-Bold').fontSize(12).fillColor(TEAL_DEEP).text('PAYMENT RECEIPT', cardX + 14, headTop + 9, { characterSpacing: 0.6 });
    doc.font('Helvetica').fontSize(7.5).fillColor(GREY).text('RECEIPT NO.', cardX + 14, headTop + 27, { characterSpacing: 0.6 });
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor(NAVY).text(d.receiptNumber, cardX + 14, headTop + 37, { width: cardW - 22 });
    doc.font('Helvetica').fontSize(8).fillColor(GREY).text(`Payment date: ${formatDate(d.receiptDate)}`, cardX + 14, headTop + 51);
    doc.text(`Payment mode: ${d.thisPayment.modeLabel}`, cardX + 14, headTop + 62, { width: cardW - 22 });
    doc.text('Payment status:', cardX + 14, headTop + 79);
    const statusColor = d.statusLabel === 'PAID' ? GREEN : d.statusLabel === 'PARTLY PAID' || d.statusLabel === 'CANCELLED' ? RED : TEAL;
    const pillW = doc.font('Helvetica-Bold').fontSize(7.5).widthOfString(d.statusLabel) + 14;
    doc.roundedRect(cardX + 76, headTop + 77, pillW, 12, 6).fill(statusColor);
    doc.fillColor('#FFFFFF').text(d.statusLabel, cardX + 83, headTop + 79.5, { characterSpacing: 0.4 });

    let y = Math.max(headBottom, headTop + cardH) + 16;
    doc.moveTo(L, y).lineTo(R, y).lineWidth(1).strokeColor(LINE).stroke();
    y += 14;

    // ---------------------------------------------------------------- billed to / booking
    const colW = (W - 14) / 2;
    const infoCard = (x: number, title: string, rows: [string, string | null][]) => {
      const shown = rows.filter((r): r is [string, string] => Boolean(r[1]));
      doc.font('Helvetica').fontSize(9);
      const valueW = colW - 112;
      const rowHeights = shown.map(([, v]) => Math.max(13, doc.heightOfString(t(v), { width: valueW }) + 3));
      const h = 30 + rowHeights.reduce((s, r) => s + r, 0) + 6;
      doc.roundedRect(x, y, colW, h, 8).lineWidth(0.8).strokeColor(LINE).stroke();
      doc.font('Helvetica-Bold').fontSize(8).fillColor(TEAL).text(title.toUpperCase(), x + 12, y + 10, { characterSpacing: 0.8 });
      let ry = y + 26;
      shown.forEach(([label, value], i) => {
        doc.font('Helvetica').fontSize(8).fillColor(GREY).text(label, x + 12, ry + 1, { width: 92 });
        doc.font('Helvetica-Bold').fontSize(9).fillColor(INK).text(t(value), x + 100, ry, { width: valueW });
        ry += rowHeights[i]!;
      });
      return h;
    };
    const visit = d.visitDate ? `${formatDate(d.visitDate)}${d.slotLabel ? `, ${d.slotLabel}` : ''}` : null;
    const h1 = infoCard(L, 'Billed to', [
      ['Name', d.account.name ?? 'Customer'],
      ['Mobile', d.account.phone],
      ['Email', d.account.email],
    ]);
    const h2 = infoCard(L + colW + 14, 'Booking details', [
      ['Booking no.', d.orderNumber],
      ['Booked on', formatDate(d.bookingDate)],
      ['Collection', d.collectionLabel],
      ['Visit', visit],
      ['Address', d.collectionPlace],
    ]);
    y += Math.max(h1, h2) + 18;

    // ---------------------------------------------------------------- tests & packages
    const cols = { no: L + 8, name: L + 30, patient: L + 268, mrp: L + 366, amount: L + 432 };
    const nameW = cols.patient - cols.name - 10;
    const tableHeader = () => {
      doc.roundedRect(L, y, W, 22, 5).fill(TEAL_DEEP);
      doc.font('Helvetica-Bold').fontSize(8).fillColor('#FFFFFF');
      doc.text('#', cols.no, y + 7);
      doc.text('TEST / PACKAGE', cols.name, y + 7, { characterSpacing: 0.4 });
      doc.text('PATIENT', cols.patient, y + 7, { characterSpacing: 0.4 });
      doc.text('MRP', cols.mrp, y + 7, { width: 58, align: 'right' });
      doc.text('AMOUNT', cols.amount, y + 7, { width: R - cols.amount - 8, align: 'right' });
      y += 22;
    };
    tableHeader();

    d.lines.forEach((line, i) => {
      const sub = [line.typeLabel, line.addedAtCollection ? 'added at collection' : null].filter(Boolean).join(' · ');
      const includes = line.includes.length ? `Includes: ${line.includes.join(', ')}` : '';
      doc.font('Helvetica-Bold').fontSize(9.5);
      const nameH = doc.heightOfString(t(line.itemName), { width: nameW });
      doc.font('Helvetica').fontSize(7.5);
      const subH = doc.heightOfString(sub, { width: nameW });
      const incH = includes ? doc.heightOfString(t(includes), { width: nameW }) + 2 : 0;
      const rowH = Math.max(30, nameH + subH + incH + 14);

      if (y + rowH > bottomLimit) {
        doc.addPage();
        y = 40;
        tableHeader();
      }
      if (i % 2 === 1) doc.rect(L, y, W, rowH).fill('#F6FAFB');

      doc.font('Helvetica').fontSize(9).fillColor(GREY).text(String(i + 1), cols.no, y + 7);
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor(INK).text(t(line.itemName), cols.name, y + 7, { width: nameW });
      doc.font('Helvetica').fontSize(7.5).fillColor(TEAL).text(sub, cols.name, doc.y + 1, { width: nameW });
      if (includes) doc.font('Helvetica').fontSize(7.5).fillColor(GREY).text(t(includes), cols.name, doc.y + 2, { width: nameW });
      doc.font('Helvetica').fontSize(8.5).fillColor(INK).text(t(line.patient), cols.patient, y + 7, { width: cols.mrp - cols.patient - 4 });
      const showMrp = line.mrp > line.price;
      doc.font('Helvetica').fontSize(8.5).fillColor(GREY).text(showMrp ? rupees(line.mrp) : '—', cols.mrp, y + 7, { width: 58, align: 'right' });
      doc.font('Helvetica-Bold').fontSize(9).fillColor(INK).text(rupees(line.price), cols.amount, y + 7, { width: R - cols.amount - 8, align: 'right' });
      y += rowH;
      doc.moveTo(L, y).lineTo(R, y).lineWidth(0.5).strokeColor(LINE).stroke();
    });
    y += 14;

    // ---------------------------------------------------------------- bill and payments
    const summaryRows: { label: string; value: string; tone?: 'bold' | 'green' | 'red' | 'muted' }[] = [];
    if (d.savings > 0) {
      summaryRows.push({ label: 'Total MRP', value: rupees(d.mrpTotal), tone: 'muted' });
      summaryRows.push({ label: 'You saved on MRP', value: `- ${rupees(d.savings)}`, tone: 'green' });
    }
    summaryRows.push({ label: 'Subtotal', value: rupees(d.subtotal) });
    if (d.discount > 0) summaryRows.push({ label: `Coupon discount${d.couponCode ? ` (${d.couponCode})` : ''}`, value: `- ${rupees(d.discount)}`, tone: 'green' });
    summaryRows.push({ label: d.collectionFee > 0 ? 'Additional collection charge' : 'Collection charge', value: d.collectionFee > 0 ? rupees(d.collectionFee) : 'FREE' });
    if (d.printingCharge > 0) summaryRows.push({ label: 'Printing charge', value: rupees(d.printingCharge) });

    const sumW = 250;
    const sumX = R - sumW;
    const paymentsH = d.payments.reduce((s, p) => s + (p.detail ? 26 : 16), 0);
    const several = d.payments.length > 1;
    const blockH = 16 * summaryRows.length + 26 + 14 + paymentsH + 28 + (several ? 16 : 0) + (d.balanceDue > 0 ? 16 : 0) + (d.refunded > 0 ? 16 : 0) + 20;
    if (y + blockH > bottomLimit) {
      doc.addPage();
      y = 40;
    }
    const blockTop = y;
    doc.roundedRect(sumX, y, sumW, blockH, 8).fill(SOFT);
    let sy = y + 12;
    const sumRow = (label: string, value: string, tone?: 'bold' | 'green' | 'red' | 'muted') => {
      const bold = tone === 'bold';
      const color = tone === 'green' ? GREEN : tone === 'red' ? RED : tone === 'muted' ? GREY : INK;
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 10 : 8.5).fillColor(tone === 'muted' ? GREY : bold ? INK : GREY).text(t(label), sumX + 14, sy, { width: 150 });
      doc.font(bold || tone === 'green' || tone === 'red' ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 10 : 8.5).fillColor(color).text(value, sumX + 150, sy, { width: sumW - 164, align: 'right' });
      sy += 16;
    };
    summaryRows.forEach((r) => sumRow(r.label, r.value, r.tone));
    doc.moveTo(sumX + 14, sy + 2).lineTo(sumX + sumW - 14, sy + 2).lineWidth(0.8).strokeColor(TEAL).stroke();
    sy += 9;
    sumRow('Grand total', rupees(d.grandTotal), 'bold');
    sy += 4;
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor(TEAL).text(several ? 'PAYMENTS RECEIVED ON THIS BOOKING' : 'PAYMENT RECEIVED', sumX + 14, sy, { characterSpacing: 0.6 });
    sy += 13;
    for (const p of d.payments) {
      if (several && p.current) doc.roundedRect(sumX + 8, sy - 3, sumW - 16, p.detail ? 25 : 16, 4).lineWidth(0.8).strokeColor(GREEN).stroke();
      sumRow(several && p.current ? `${p.label}  (this receipt)` : p.label, rupees(p.amount));
      if (p.detail) {
        doc.font('Helvetica').fontSize(7).fillColor(GREY).text(t(p.detail), sumX + 14, sy - 4, { width: sumW - 28 });
        sy += 10;
      }
    }
    doc.roundedRect(sumX + 8, sy + 2, sumW - 16, 20, 5).fill(GREEN);
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#FFFFFF').text(several ? 'Received (this receipt)' : 'Amount received', sumX + 16, sy + 7);
    doc.text(rupees(d.thisPayment.amount), sumX + 150, sy + 7, { width: sumW - 166, align: 'right' });
    sy += 28;
    if (several) sumRow('Total paid on this booking', rupees(d.totalPaid), 'bold');
    if (d.balanceDue > 0) sumRow('Balance due', rupees(d.balanceDue), 'red');
    if (d.refunded > 0) sumRow('Refunded', `- ${rupees(d.refunded)}`, 'red');

    // Left of the bill: amount in words and notes.
    const leftW = sumX - L - 18;
    let ly = blockTop + 4;
    doc.font('Helvetica-Bold').fontSize(8).fillColor(TEAL).text('AMOUNT RECEIVED IN WORDS', L, ly, { characterSpacing: 0.6 });
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor(INK).text(amountInWords(d.thisPayment.amount), L, ly + 13, { width: leftW });
    ly = doc.y + 14;
    doc.font('Helvetica-Bold').fontSize(8).fillColor(TEAL).text('NOTE', L, ly, { characterSpacing: 0.6 });
    doc.font('Helvetica').fontSize(8).fillColor(GREY).text(
      'Your reports are shared on your registered mobile number and email, and stay in your account on our website and app. Please keep this receipt for your records.',
      L,
      ly + 12,
      { width: leftW },
    );
    y = Math.max(blockTop + blockH, doc.y) + 22;

    // ---------------------------------------------------------------- footer
    if (y > bottomLimit) {
      doc.addPage();
      y = 40;
    }
    doc.font('Helvetica-Bold').fontSize(10).fillColor(NAVY).text(`Thank you for choosing ${company.name}!`, L, y, { width: W, align: 'center' });
    doc.font('Helvetica').fontSize(7.5).fillColor(GREY).text('This is a computer-generated receipt and does not require a signature.', L, doc.y + 3, { width: W, align: 'center' });

    // Page numbers and the bottom band on every page.
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(range.start + i);
      // Writing inside the bottom margin would make pdfkit start a new page.
      doc.page.margins.bottom = 0;
      const ph = doc.page.height;
      doc.rect(0, ph - 6, pageW, 6).fill(TEAL_DEEP);
      doc.font('Helvetica').fontSize(7).fillColor(GREY).text(`${d.receiptNumber}   ·   Page ${i + 1} of ${range.count}`, L, ph - 24, { width: W, align: 'right', lineBreak: false });
    }
    doc.end();
  });
}
