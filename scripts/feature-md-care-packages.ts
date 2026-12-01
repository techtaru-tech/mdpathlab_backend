// Home page / packages page content for the MD CARE full body checkups (client request 2026-11-30):
//  - every MD CARE package gets a proper subtitle, "Best for", badge and the list of tests on its card;
//  - the three most booked (Basic, Advance, Complete) are the featured ones: they lead the packages page and are the
//    only packages in the home page's packages section — every other package is un-featured;
//  - MD CARE 02 Complete Care is ₹2499 (was ₹2500), city prices included.
//  - any other package whose card is empty gets its included tests as highlights, and a "Best for" + badge from its
//    category (only empty fields are filled).
// Safe to run again. Dry run by default; --apply writes.
//
// Usage: npx tsx scripts/feature-md-care-packages.ts [--apply]
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const APPLY = process.argv.includes('--apply');

type Content = { subtitle: string; bestFor: string; badge: string; highlights: string[]; featured: boolean; price?: number };

const BASE = ['Complete Blood Count (CBC)', 'Fasting Blood Sugar', 'Thyroid Profile (T3, T4, TSH)', 'Liver Function Test (LFT)', 'Kidney Function Test with eGFR', 'Lipid Profile', 'Calcium'];

const CONTENT: Record<string, Content> = {
  'md-care-0-1-md-basic-care': {
    subtitle: 'Your yearly essential check — blood count, sugar, thyroid, liver, kidney, cholesterol and calcium.',
    bestFor: 'Adults 18+ · yearly check',
    badge: 'Most booked',
    highlights: BASE,
    featured: true,
  },
  'md-care-01-md-advance-care': {
    subtitle: 'Everything in Basic Care plus HbA1c, iron, ESR and urine — a closer look at diabetes, anaemia and infection.',
    bestFor: 'Adults 25+ · busy lifestyle',
    badge: 'Most booked',
    highlights: [...BASE, 'HbA1c (3-month sugar average)', 'Iron Profile', 'ESR', 'Urine Routine'],
    featured: true,
  },
  'md-care-02-md-complete-care': {
    subtitle: 'Advance Care plus Vitamin D, Vitamin B12 and Testosterone — the complete picture of your health.',
    bestFor: 'Adults 30+ · complete check',
    badge: 'Most booked',
    highlights: [...BASE, 'HbA1c', 'Iron Profile', 'ESR', 'Urine Routine', 'Vitamin D', 'Vitamin B12', 'Testosterone'],
    featured: true,
    price: 2499,
  },
  'md-care-03-md-premium-care': {
    subtitle: 'Complete check with vitamins and inflammation markers — RA factor and CRP for joints and heart.',
    bestFor: 'Adults 40+ · joint & heart care',
    badge: 'Premium',
    highlights: [...BASE, 'HbA1c', 'Iron Profile', 'ESR', 'Urine Routine', 'Vitamin D', 'Vitamin B12', 'CRP', 'RA Factor'],
    featured: false,
  },
  'md-care-04-md-executive-care': {
    subtitle: 'Our most complete check — vitamins, inflammation markers and PSA prostate screening.',
    bestFor: 'Men 40+ · executive check',
    badge: 'Executive',
    highlights: [...BASE, 'HbA1c', 'Iron Profile', 'ESR', 'Urine Routine', 'Vitamin D', 'Vitamin B12', 'CRP', 'RA Factor', 'PSA (prostate)'],
    featured: false,
  },
};

const log = (s: string) => console.log((APPLY ? '' : '[dry run] ') + s);

async function main() {
  const slugs = Object.keys(CONTENT);
  const found = await prisma.package.findMany({ where: { slug: { in: slugs } } });
  for (const slug of slugs) if (!found.some((p) => p.slug === slug)) throw new Error(`Package ${slug} not found — run scripts/seed-md-care-packages.ts first`);

  for (const pkg of found) {
    const c = CONTENT[pkg.slug]!;
    log(`${pkg.name}: badge "${c.badge}", best for "${c.bestFor}", ${c.highlights.length} highlights${c.featured ? ', FEATURED' : ''}${c.price && c.price !== pkg.price ? `, price ₹${pkg.price} → ₹${c.price}` : ''}`);
    if (!APPLY) continue;
    await prisma.package.update({
      where: { id: pkg.id },
      data: { subtitle: c.subtitle, bestFor: c.bestFor, badge: c.badge, highlights: c.highlights, isFeatured: c.featured, ...(c.price ? { price: c.price } : {}) },
    });
    if (c.price) await prisma.cityPrice.updateMany({ where: { itemType: 'PACKAGE', itemId: pkg.id }, data: { price: c.price } });
  }

  // Only the three most booked are featured.
  const others = await prisma.package.findMany({ where: { isFeatured: true, slug: { notIn: slugs } }, select: { id: true, name: true } });
  for (const o of others) log(`un-feature ${o.name}`);
  if (APPLY && others.length) await prisma.package.updateMany({ where: { id: { in: others.map((o) => o.id) } }, data: { isFeatured: false } });

  // Every other package with an empty card: its real included tests as the highlights, and a "Best for" + badge from
  // its category. Only empty fields are filled — anything admin has written stays as it is.
  const BY_CATEGORY: Record<string, { bestFor: string; badge: string }> = {
    'full-body-checkup': { bestFor: 'Adults · yearly check', badge: 'Full body' },
    diabetes: { bestFor: 'Diabetes care', badge: 'Diabetes' },
    heart: { bestFor: 'Heart health', badge: 'Heart' },
    cancer: { bestFor: 'Cancer screening', badge: 'Cancer screening' },
    pregnancy: { bestFor: 'Pregnancy & fertility', badge: 'Pregnancy' },
    vitamins: { bestFor: 'Anaemia & nutrition', badge: 'Anaemia' },
    women: { bestFor: 'Women', badge: "Women's health" },
    senior: { bestFor: 'Seniors 60+', badge: 'Senior care' },
    hormone: { bestFor: 'Hormone balance', badge: 'Hormones' },
  };
  const bare = await prisma.package.findMany({
    where: { slug: { notIn: slugs }, OR: [{ highlights: { isEmpty: true } }, { bestFor: null }, { bestFor: '' }, { badge: null }, { badge: '' }] },
    include: { category: true, items: { include: { profile: { select: { name: true } }, parameter: { select: { name: true } } } } },
  });
  for (const pkg of bare) {
    const tests = pkg.items.map((i) => i.profile?.name ?? i.parameter?.name).filter((n): n is string => Boolean(n));
    const cat = (pkg.category && BY_CATEGORY[pkg.category.slug]) ?? { bestFor: 'Adults', badge: 'Health package' };
    const data = {
      ...(pkg.highlights.length ? {} : { highlights: tests.slice(0, 10) }),
      ...(pkg.bestFor ? {} : { bestFor: cat.bestFor }),
      ...(pkg.badge ? {} : { badge: cat.badge }),
    };
    if (!Object.keys(data).length) continue;
    log(`fill ${pkg.name}: ${Object.keys(data).join(', ')}`);
    if (APPLY) await prisma.package.update({ where: { id: pkg.id }, data });
  }

  console.log(APPLY ? 'Done.' : 'Dry run — nothing written. Add --apply.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
