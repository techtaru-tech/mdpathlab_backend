import { Prisma } from '@prisma/client';
import { addOnCommissionPaise } from './phlebo-commission.service';

describe('addOnCommissionPaise', () => {
  it('is the rate on the add-on price, in paise', () => {
    expect(addOnCommissionPaise(800, 12.5)).toBe(10_000);
    expect(addOnCommissionPaise(449, new Prisma.Decimal('10'))).toBe(4_490);
  });

  it('rounds to the nearest paisa', () => {
    expect(addOnCommissionPaise(333, '7.33')).toBe(2_441);
  });

  it('is zero at a zero rate', () => {
    expect(addOnCommissionPaise(1500, 0)).toBe(0);
  });
});
