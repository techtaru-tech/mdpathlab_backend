import { categoryRule, lineFeePaise, settleOrder, type SettlementOrder } from './lab-settlement-math';
import { settlementTotals } from './lab-settlements.service';

const base: SettlementOrder = {
  labId: 'lab1',
  lines: [
    { itemType: 'PROFILE', itemId: 'a', name: 'Thyroid Profile', priceRupees: 500, category: 'ROUTINE' },
    { itemType: 'PARAMETER', itemId: 'b', name: 'HbA1c', priceRupees: 300, category: 'SPECIAL' },
  ],
  totalRupees: 800,
  collectionFeeRupees: 0,
  printingChargeRupees: 0,
  refundedPaise: 0,
  paymentMethod: 'ONLINE',
  collectionType: 'HOME',
  collectionPaymentMode: null,
  collectedAmountRupees: null,
  phlebotomistLabId: null,
};

describe('lineFeePaise', () => {
  it('takes a % of the price, or a flat amount, never more than the price', () => {
    expect(lineFeePaise(500, { type: 'PERCENT', value: 20 })).toBe(10_000);
    expect(lineFeePaise(500, { type: 'FLAT', value: 75 })).toBe(7_500);
    expect(lineFeePaise(50, { type: 'FLAT', value: 75 })).toBe(5_000);
    expect(lineFeePaise(333, { type: 'PERCENT', value: 12.5 })).toBe(4_163);
  });
});

describe('settleOrder', () => {
  it('online: MD Path Lab holds the money and owes the lab the prices less its fee', () => {
    const s = settleOrder(base, () => ({ type: 'PERCENT', value: 20 }));
    expect(s.feePaise).toBe(16_000);
    expect(s.labEarningPaise).toBe(64_000);
    expect(s.heldByLabPaise).toBe(0);
    expect(s.amountPaise).toBe(64_000);
  });

  it('takes each line’s category rate (Routine / Special / Package)', () => {
    const rates = { ROUTINE: 10, SPECIAL: 25, PACKAGE: 15 };
    const s = settleOrder(base, (l) => categoryRule(rates, l.category));
    expect(s.feePaise).toBe(5_000 + 7_500);
    expect(s.breakdown.map((b) => b.category)).toEqual(['ROUTINE', 'SPECIAL']);
  });

  it('cash taken by the lab’s own phlebotomist: the lab owes MD Path Lab its fee', () => {
    const s = settleOrder(
      { ...base, paymentMethod: 'COD', collectionPaymentMode: 'CASH', collectedAmountRupees: 850, collectionFeeRupees: 50, totalRupees: 850, phlebotomistLabId: 'lab1' },
      () => ({ type: 'PERCENT', value: 20 }),
    );
    expect(s.extrasPaise).toBe(5_000); // its own phlebotomist collected → it keeps the collection fee
    expect(s.labEarningPaise).toBe(69_000);
    expect(s.heldByLabPaise).toBe(85_000);
    expect(s.amountPaise).toBe(-16_000);
  });

  it('cash taken by a central phlebotomist: MD Path Lab holds it, the lab gets no collection fee', () => {
    const s = settleOrder(
      { ...base, paymentMethod: 'COD', collectionPaymentMode: 'CASH', collectedAmountRupees: 850, collectionFeeRupees: 50, totalRupees: 850, phlebotomistLabId: null },
      () => ({ type: 'PERCENT', value: 20 }),
    );
    expect(s.heldByLabPaise).toBe(0);
    expect(s.amountPaise).toBe(64_000);
  });

  it('a centre visit paid at the lab counts as held by the lab', () => {
    const s = settleOrder({ ...base, paymentMethod: 'COD', collectionType: 'CENTER' }, () => ({ type: 'FLAT', value: 100 }));
    expect(s.heldByLabPaise).toBe(80_000);
    expect(s.amountPaise).toBe(60_000 - 80_000);
  });

  it('UPI at the door goes to MD Path Lab’s account', () => {
    const s = settleOrder({ ...base, paymentMethod: 'COD', collectionPaymentMode: 'UPI', collectedAmountRupees: 800, phlebotomistLabId: 'lab1' }, () => ({ type: 'PERCENT', value: 0 }));
    expect(s.heldByLabPaise).toBe(0);
    expect(s.amountPaise).toBe(80_000);
  });

  it('a partial refund cuts the lab’s earning in proportion', () => {
    const s = settleOrder({ ...base, refundedPaise: 40_000 }, () => ({ type: 'PERCENT', value: 20 }));
    expect(s.refundCutPaise).toBe(32_000);
    expect(s.labEarningPaise).toBe(32_000);
  });
});

describe('settlementTotals', () => {
  it('nets bookings, reversals and money moved', () => {
    const e = (type: string, amountPaise: number, extra: Partial<Record<'testsPaise' | 'feePaise' | 'labEarningPaise' | 'heldByLabPaise', number>> = {}) => ({
      type,
      amountPaise,
      testsPaise: extra.testsPaise ?? null,
      feePaise: extra.feePaise ?? null,
      labEarningPaise: extra.labEarningPaise ?? null,
      heldByLabPaise: extra.heldByLabPaise ?? null,
    });
    const t = settlementTotals([
      e('ORDER', 64_000, { testsPaise: 80_000, feePaise: 16_000, labEarningPaise: 64_000 }),
      e('ORDER', -16_000, { testsPaise: 80_000, feePaise: 16_000, labEarningPaise: 64_000, heldByLabPaise: 80_000 }),
      e('ORDER_REVERSAL', 16_000, { testsPaise: 80_000, feePaise: 16_000, labEarningPaise: 64_000, heldByLabPaise: 80_000 }),
      e('PAYOUT_TO_LAB', -50_000),
      e('ADJUSTMENT', 1_000),
    ]);
    expect(t.bookings).toBe(1);
    expect(t.feePaise).toBe(16_000);
    expect(t.paidToLabPaise).toBe(50_000);
    expect(t.balancePaise).toBe(64_000 - 16_000 + 16_000 - 50_000 + 1_000);
  });
});
