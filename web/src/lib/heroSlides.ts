import heroPathologist from "@/assets/hero-pathologist.jpg";
import heroEssential from "@/assets/hero-essential.jpg";
import heroAdvanced from "@/assets/hero-advanced.jpg";
import heroSenior from "@/assets/hero-senior.jpg";

// The home page hero banners — the website's Hero and admin → Settings (which shows what is live) both read these.

export type HeroSlide = {
  id: string;
  kind: "brand" | "package";
  eyebrow: string;
  title: string;
  accent?: string;
  description: string;
  tests?: number;
  price?: number;
  mrp?: number;
  slug?: string;
  image: string;
  alt: string;
};

export const brandSlide: HeroSlide = {
  id: "brand",
  kind: "brand",
  eyebrow: "NABL + CAP accredited",
  title: "Lab-grade diagnostics,",
  accent: "delivered to your doorstep",
  description:
    "Book 4,500+ tests and full body health packages with free home sample collection, same-day reports and a complimentary doctor consultation.",
  image: heroPathologist,
  alt: "MD Path Lab pathologist standing in a NABL accredited diagnostic laboratory",
};

// The three most booked packages. Words are fixed here; price, MRP and parameter count come from the live catalogue
// (the numbers below only show until it loads), so the banner always matches the package page.
export const packageSlides: HeroSlide[] = [
  {
    id: "md-care-0-1-md-basic-care",
    kind: "package",
    eyebrow: "Most booked · Yearly check",
    title: "MD Care Basic",
    description: "Your essential yearly check — sugar, thyroid, liver, kidney and cholesterol.",
    tests: 63,
    price: 799,
    mrp: 2200,
    slug: "md-care-0-1-md-basic-care",
    image: heroEssential,
    alt: "MD Care Basic full body checkup — home sample collection",
  },
  {
    id: "md-care-01-md-advance-care",
    kind: "package",
    eyebrow: "Most booked · Sugar, iron & more",
    title: "MD Care Advance",
    description: "Basic Care plus HbA1c, iron, ESR and urine — catch diabetes and anaemia early.",
    tests: 87,
    price: 1499,
    mrp: 3200,
    slug: "md-care-01-md-advance-care",
    image: heroAdvanced,
    alt: "MD Care Advance full body checkup — home sample collection",
  },
  {
    id: "md-care-02-md-complete-care",
    kind: "package",
    eyebrow: "Most booked · Complete check",
    title: "MD Care Complete",
    description: "Advance Care plus Vitamin D, B12 and Testosterone — your complete health picture.",
    tests: 90,
    price: 2499,
    mrp: 7200,
    slug: "md-care-02-md-complete-care",
    image: heroSenior,
    alt: "MD Care Complete full body checkup — home sample collection",
  },
];
