/**
 * One-off: selling prices that end in 0 become one rupee less (2500 → 2499, 1800 → 1799, 350 → 349) for tests,
 * profiles, packages, radiology and city prices. MRP (the struck-through price), ₹0 items and past bookings are not
 * touched. Dry run by default; pass --apply to save.
 *
 *   npx tsx scripts/charm-prices.ts            # shows what would change
 *   npx tsx scripts/charm-prices.ts --apply    # changes it
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const apply = process.argv.includes('--apply');
const round = (price: number) => price > 0 && price % 10 === 0;

type Row = { id: string; price: number; mrp: number; name?: string | null };
type Delegate = { findMany: (a: unknown) => Promise<Row[]>; update: (a: unknown) => Promise<unknown> };

async function main() {
  const tables: [string, Delegate, boolean][] = [
    ['Tests (parameters)', prisma.parameter as unknown as Delegate, true],
    ['Profiles', prisma.profile as unknown as Delegate, true],
    ['Packages', prisma.package as unknown as Delegate, true],
    ['Radiology', prisma.radiologyTest as unknown as Delegate, true],
    ['City prices', prisma.cityPrice as unknown as Delegate, false],
  ];
  let total = 0;
  for (const [label, model, hasName] of tables) {
    const rows = (await model.findMany({ select: { id: true, price: true, mrp: true, ...(hasName ? { name: true } : {}) } })).filter((r) => round(r.price));
    total += rows.length;
    console.log(`${label}: ${rows.length} to change`);
    for (const r of rows.slice(0, 5)) console.log(`   ${r.name ?? r.id}: ₹${r.price} → ₹${r.price - 1} (MRP ₹${r.mrp})`);
    if (apply) await prisma.$transaction(rows.map((r) => model.update({ where: { id: r.id }, data: { price: r.price - 1 } }) as never));
  }
  console.log(apply ? `Done — ${total} prices changed.` : `Dry run — ${total} prices would change. Run again with --apply to save.`);
}

main().finally(() => prisma.$disconnect());
