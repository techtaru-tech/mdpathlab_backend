import {
  Activity,
  Baby,
  ClipboardCheck,
  Dna,
  Droplet,
  FlaskConical,
  HeartPulse,
  Ribbon,
  Stethoscope,
  Wind,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

// Icon per known category slug — shared between the header's mega-menu and the homepage's
// "shop by health concern" section so the two never drift into different icon choices for the
// same category. A genuinely new category (admin-added later) falls back to Stethoscope below
// rather than needing a code change every time.
export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  "full-body-checkup": ClipboardCheck,
  heart: HeartPulse,
  cancer: Ribbon,
  thyroid: Activity,
  diabetes: Droplet,
  pregnancy: Baby,
  "allergy-intolerance": Wind,
  hormone: FlaskConical,
  "dna-test": Dna,
};

export function iconForCategory(slug: string): LucideIcon {
  return CATEGORY_ICONS[slug] ?? Stethoscope;
}

// Full-colour icons (public/icons/categories/<slug>.svg — the category artwork without its tile background).
const COLOUR_ICON_SLUGS = new Set([
  "full-body-checkup",
  "heart",
  "cancer",
  "thyroid",
  "diabetes",
  "pregnancy",
  "allergy-intolerance",
  "hormone",
  "dna-test",
  "kidney",
  "liver",
  "senior",
  "vitamins",
  "women",
]);

/**
 * A category's full-colour icon, no background. A faint light outline (drop-shadow) keeps the darker icons readable
 * on the teal menu bar. A category added later without its own artwork shows the line icon (in the text colour).
 * Size it with className (e.g. h-6 w-6).
 */
export function CategoryIcon({ slug, className }: { slug: string; className?: string }) {
  const Fallback = iconForCategory(slug);
  return (
    <span className={cn("grid shrink-0 place-items-center", className)}>
      {COLOUR_ICON_SLUGS.has(slug) ? (
        <img
          src={`/icons/categories/${slug}.svg`}
          alt=""
          aria-hidden="true"
          className="h-full w-full object-contain [filter:drop-shadow(0_0_0.6px_rgba(255,255,255,0.95))_drop-shadow(0_0_1.5px_rgba(255,255,255,0.45))]"
        />
      ) : (
        <Fallback className="h-[70%] w-[70%]" />
      )}
    </span>
  );
}

// Exact order the client's reference navigation uses — shown in this order rather than plain
// alphabetical (which is what the API returns). Anything an admin adds later that isn't in this
// list just falls to the end, alphabetically.
export const FEATURED_CATEGORY_SLUGS = [
  "full-body-checkup",
  "heart",
  "cancer",
  "thyroid",
  "diabetes",
  "pregnancy",
  "allergy-intolerance",
  "hormone",
  "dna-test",
];

// Categories that exist for the mobile app's Home screen only — the website's menu and "shop by
// health concern" section deliberately don't list them.
const APP_ONLY_CATEGORY_SLUGS = ["senior", "vitamins", "kidney", "liver", "women"];

export function websiteCategories<T extends { slug: string }>(categories: T[]): T[] {
  return categories.filter((c) => !APP_ONLY_CATEGORY_SLUGS.includes(c.slug));
}

export function sortCategoriesFeaturedFirst<T extends { slug: string; name: string }>(categories: T[]): T[] {
  return [...categories].sort((a, b) => {
    const ai = FEATURED_CATEGORY_SLUGS.indexOf(a.slug);
    const bi = FEATURED_CATEGORY_SLUGS.indexOf(b.slug);
    if (ai === -1 && bi === -1) return a.name.localeCompare(b.name);
    if (ai === -1) return 1;
    if (bi === -1) return -1;
    return ai - bi;
  });
}
