import { createFileRoute, Link } from "@tanstack/react-router";
import { RichText } from "@/components/RichText";
import { useEffect, useState } from "react";
import { PriceSortSelect, sortByPrice, type PriceSort } from "@/components/PriceSortSelect";
import { Check, FileText, Home, Sparkles, Timer, Users } from "lucide-react";
import { ImageBanner } from "@/components/ui-kit/ImageBanner";
import { usePageBanner } from "@/lib/page-banners";
import { catalogueApi } from "@/lib/catalogue";
import { useSelectedCity } from "@/lib/selectedCity";
import { RevealGroup, RevealItem } from "@/components/ui-kit/Reveal";
import { cn } from "@/lib/utils";

const title = "Full Body Health Checkup Packages — MD Path Lab";
const description =
  "Compare full body checkup packages from ₹899 with up to 94 parameters, free home collection, same-day reports and a complimentary doctor consultation.";

type CardPkg = { price: number; mrp: number; highlights: string[]; includedItems?: string[] };

/** Whole-percent saving on MRP; 0 when there is none (free package, MRP not set, or price at/above MRP). */
function discountPercent(p: CardPkg): number {
  if (!(p.mrp > 0) || p.price >= p.mrp) return 0;
  return Math.round(100 - (p.price / p.mrp) * 100);
}

const CARD_TESTS_SHOWN = 5;

/** The package's own tests (as on the home page cards), else the admin's highlights; the first few and a count. */
function cardTests(p: CardPkg): { shown: string[]; more: number } {
  const all = p.includedItems?.length ? p.includedItems : p.highlights;
  return {
    shown: all.slice(0, CARD_TESTS_SHOWN),
    more: Math.max(0, all.length - CARD_TESTS_SHOWN),
  };
}

export const Route = createFileRoute("/packages/")({
  loader: () => catalogueApi.listPackages(),
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PackagesPage,
});

const tabs = ["All packages", "Under ₹1500", "60+ parameters"];

function PackagesPage() {
  const loaderPackages = Route.useLoaderData();

  // Loader data is fetched without a city (SSR has no access to the client's saved selection),
  // so once the header's selected city resolves client-side, refetch with its price overrides
  // applied — same after-hydration-swap pattern as useCityCount/useSiteStats.
  const { city } = useSelectedCity();
  const [packages, setPackages] = useState(loaderPackages);
  useEffect(() => {
    if (!city) return;
    let cancelled = false;
    catalogueApi
      .listPackages(city.id)
      .then((rows) => {
        if (!cancelled) setPackages(rows);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [city]);

  const [tab, setTab] = useState(tabs[0]);
  const [sort, setSort] = useState<PriceSort>("");
  const list = sortByPrice(
    packages.filter((p) =>
      tab === "Under ₹1500" ? p.price < 1500 : tab === "60+ parameters" ? p.parameters >= 60 : true,
    ),
    sort,
  );

  const packagesBanner = usePageBanner("packages");
  return (
    <>
      <ImageBanner
        crumb="Full body checkup"
        eyebrow="Health packages"
        title="Full body health checkups designed by our pathologists"
        description="Every package is built around a life stage, reviewed by our medical board, with a free consultation to walk you through your results."
        image={packagesBanner}
        alt="Full body health checkup with free home sample collection"
        highlights={[
          { icon: Home, label: "Free home sample collection" },
          { icon: FileText, label: "Reports within 24 hours" },
        ]}
      />

      <section className="py-12 lg:py-16">
        <div className="container-page">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="no-scrollbar flex min-w-0 gap-2 overflow-x-auto">
              {tabs.map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={cn(
                    "shrink-0 rounded-full px-5 py-2.5 text-sm font-bold transition-colors",
                    tab === t
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-foreground/70 hover:text-primary",
                  )}
                >
                  {t}
                </button>
              ))}
            </div>
            <PriceSortSelect value={sort} onChange={setSort} />
          </div>

          <RevealGroup className="mt-10 grid gap-6 md:grid-cols-2 xl:grid-cols-4">
            {list.map((p) => (
              <RevealItem key={p.slug} className="h-full">
                <Link
                  to="/packages/$slug"
                  params={{ slug: p.slug }}
                  className={cn(
                    "lift-on-hover relative flex h-full flex-col overflow-hidden rounded-[var(--radius-lg)] p-7",
                    p.featured
                      ? "bg-primary text-primary-foreground shadow-[var(--shadow-lift)]"
                      : "catalogue-card",
                  )}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[10px] font-bold tracking-wide uppercase",
                        p.featured
                          ? "bg-secondary text-secondary-foreground"
                          : "bg-primary-soft text-primary",
                      )}
                    >
                      {p.featured ? <Sparkles className="h-3 w-3" /> : null}
                      {p.badge}
                    </span>
                    {discountPercent(p) > 0 ? (
                      <span
                        className={cn(
                          "text-xs font-bold",
                          p.featured ? "text-primary-foreground/70" : "text-muted-foreground",
                        )}
                      >
                        {discountPercent(p)}% off
                      </span>
                    ) : null}
                  </div>

                  <h2 className="mt-5 text-lg leading-snug font-extrabold">
                    <RichText text={p.name} rich={p.nameRich} lightRest />
                  </h2>
                  <p
                    className={cn(
                      "mt-2 text-sm",
                      p.featured ? "text-primary-foreground/70" : "text-muted-foreground",
                    )}
                  >
                    <RichText text={p.subtitle} rich={p.subtitleRich} />
                  </p>

                  <div
                    className={cn(
                      "mt-5 grid gap-3 rounded-2xl p-3 text-xs font-semibold",
                      p.bestFor.trim() ? "grid-cols-2" : "grid-cols-1",
                      p.featured ? "bg-primary-foreground/10" : "bg-muted",
                    )}
                  >
                    {p.bestFor.trim() ? (
                      <span className="flex items-center gap-1.5">
                        <Users className="h-3.5 w-3.5 shrink-0" /> {p.bestFor}
                      </span>
                    ) : null}
                    <span className="flex items-center gap-1.5">
                      <Timer className="h-3.5 w-3.5 shrink-0" /> {p.reportsIn}
                    </span>
                  </div>

                  <ul className="mt-5 space-y-2.5 text-sm">
                    {cardTests(p).shown.map((h) => (
                      <li key={h} className="flex gap-2.5">
                        <Check
                          className={cn(
                            "h-4 w-4 shrink-0",
                            p.featured ? "text-secondary" : "text-success",
                          )}
                        />
                        <span className={p.featured ? "" : "text-muted-foreground"}>{h}</span>
                      </li>
                    ))}
                    {cardTests(p).more > 0 ? (
                      <li
                        className={cn(
                          "pl-6.5 text-xs font-bold",
                          p.featured ? "text-secondary" : "text-primary",
                        )}
                      >
                        + {cardTests(p).more} more {cardTests(p).more === 1 ? "test" : "tests"}
                      </li>
                    ) : null}
                  </ul>

                  <div className="mt-auto flex items-end justify-between gap-3 pt-7">
                    <div>
                      <p className="text-2xl font-extrabold">₹{p.price}</p>
                      <p
                        className={cn(
                          "text-xs",
                          p.featured ? "text-primary-foreground/60" : "text-muted-foreground",
                        )}
                      >
                        {p.mrp > p.price ? <span className="line-through">₹{p.mrp}</span> : null}
                        {p.mrp > p.price ? " · " : ""}
                        {p.parameters} tests
                      </p>
                    </div>
                    <span
                      className={cn(
                        "rounded-full px-4 py-2 text-xs font-bold",
                        p.featured
                          ? "bg-secondary text-secondary-foreground"
                          : "bg-primary text-primary-foreground",
                      )}
                    >
                      View details
                    </span>
                  </div>
                </Link>
              </RevealItem>
            ))}
          </RevealGroup>
        </div>
      </section>
    </>
  );
}
