// What one booking means between MD Path Lab and the lab that did it — pure, so it can be tested on its own.

export type FeeType = 'PERCENT' | 'FLAT';
export type FeeRule = { type: FeeType; value: number };

export type FeeCategory = 'ROUTINE' | 'SPECIAL' | 'PACKAGE';
/** A lab's fee: a % of the price by the test's category (the same categories as doctors' commission). */
export type CategoryRates = Record<FeeCategory, number>;

export type SettlementLine = { itemType: string; itemId: string; name: string; priceRupees: number; category: FeeCategory };

export type SettlementOrder = {
  labId: string;
  lines: SettlementLine[];
  /** Order totals in rupees, as stored on the order. */
  totalRupees: number;
  collectionFeeRupees: number;
  printingChargeRupees: number;
  refundedPaise: number;
  paymentMethod: 'ONLINE' | 'COD';
  collectionType: 'HOME' | 'CENTER';
  collectionPaymentMode: 'CASH' | 'UPI' | null;
  collectedAmountRupees: number | null;
  /** The lab of the phlebotomist who collected (null: a central MD Path Lab phlebotomist, or none). */
  phlebotomistLabId: string | null;
};

export type SettlementBreakdownLine = { name: string; priceRupees: number; category: FeeCategory; feeType: FeeType; feeValue: number; feePaise: number };

export type OrderSettlement = {
  testsPaise: number;
  feePaise: number;
  extrasPaise: number;
  refundCutPaise: number;
  labEarningPaise: number;
  heldByLabPaise: number;
  /** labEarning − heldByLab: positive → MD Path Lab owes the lab for this booking; negative → the lab owes. */
  amountPaise: number;
  breakdown: SettlementBreakdownLine[];
};

/** MD Path Lab's fee on one line: a % of its price, or a flat ₹ — never more than the line itself. */
export function lineFeePaise(priceRupees: number, rule: FeeRule): number {
  const pricePaise = Math.round(priceRupees * 100);
  const fee = rule.type === 'PERCENT' ? Math.round((pricePaise * rule.value) / 100) : Math.round(rule.value * 100);
  return Math.max(0, Math.min(pricePaise, fee));
}

/**
 * The lab earns its tests' prices less MD Path Lab's fee, plus printing, plus the collection fee when its own
 * phlebotomist collected. Coupons and wallet are MD Path Lab's (the lab is paid on list price). A partial refund
 * (paid back from MD Path Lab's account) cuts the lab's earning in the same proportion.
 * The lab already holds what it took itself: cash its own phlebotomist collected, or a centre visit paid at the lab.
 */
export function settleOrder(order: SettlementOrder, ruleFor: (line: SettlementLine) => FeeRule): OrderSettlement {
  const breakdown = order.lines.map((line) => {
    const rule = ruleFor(line);
    return { name: line.name, priceRupees: line.priceRupees, category: line.category, feeType: rule.type, feeValue: rule.value, feePaise: lineFeePaise(line.priceRupees, rule) };
  });
  const testsPaise = order.lines.reduce((s, l) => s + Math.round(l.priceRupees * 100), 0);
  const feePaise = breakdown.reduce((s, b) => s + b.feePaise, 0);
  const ownCollector = order.phlebotomistLabId !== null && order.phlebotomistLabId === order.labId;
  const extrasPaise = Math.round(order.printingChargeRupees * 100) + (ownCollector ? Math.round(order.collectionFeeRupees * 100) : 0);
  const beforeRefund = testsPaise - feePaise + extrasPaise;
  const totalPaise = Math.round(order.totalRupees * 100);
  const refundShare = totalPaise > 0 ? Math.min(1, Math.max(0, order.refundedPaise) / totalPaise) : 0;
  const refundCutPaise = Math.round(beforeRefund * refundShare);
  const labEarningPaise = beforeRefund - refundCutPaise;

  let heldByLabPaise = 0;
  if (order.paymentMethod === 'COD') {
    if (order.collectionPaymentMode === 'CASH' && ownCollector) heldByLabPaise = Math.round((order.collectedAmountRupees ?? 0) * 100);
    else if (order.collectionPaymentMode === null && order.collectionType === 'CENTER') heldByLabPaise = totalPaise;
  }
  return { testsPaise, feePaise, extrasPaise, refundCutPaise, labEarningPaise, heldByLabPaise, amountPaise: labEarningPaise - heldByLabPaise, breakdown };
}

/** The fee rule for a line from the lab's category rates. */
export function categoryRule(rates: CategoryRates, category: FeeCategory): FeeRule {
  return { type: 'PERCENT', value: rates[category] ?? 0 };
}
