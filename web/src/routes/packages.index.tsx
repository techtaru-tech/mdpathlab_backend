import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Check, ChevronRight, FileText, Home, Sparkles, Timer, Users } from "lucide-react";
import packagesBanner from "@/assets/packages-banner.jpg";
import { catalogueApi } from "@/lib/catalogue";
import { useSelectedCity } from "@/lib/selectedCity";
import { RevealGroup, RevealItem } from "@/components/ui-kit/Reveal";
import { cn } from "@/lib/utils";

const title = "Full Body Health Checkup Packages — MD Path Lab";
const description =
  "Compare full body checkup packages from ₹899 with up to 94 parameters, free home collection, same-day reports and a complimentary doctor consultation.";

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
  const list = packages.filter((p) =>
    tab === "Under ₹1500" ? p.price < 1500 : tab === "60+ parameters" ? p.parameters >= 60 : true,
  );

  return (
    <>
      <PackagesBanner />

      <section className="py-12 lg:py-16">
        <div className="container-page">
          <div className="no-scrollbar flex gap-2 overflow-x-auto">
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
                      : "surface-card hover:border-primary/25",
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
                    <span
                      className={cn(
                        "text-xs font-bold",
                        p.featured ? "text-primary-foreground/70" : "text-muted-foreground",
                      )}
                    >
                      {Math.round(100 - (p.price / p.mrp) * 100)}% off
                    </span>
                  </div>

                  <h2 className="mt-5 text-lg leading-snug font-extrabold">{p.name}</h2>
                  <p
                    className={cn(
                      "mt-2 text-sm",
                      p.featured ? "text-primary-foreground/70" : "text-muted-foreground",
                    )}
                  >
                    {p.subtitle}
                  </p>

                  <div
                    className={cn(
                      "mt-5 grid grid-cols-2 gap-3 rounded-2xl p-3 text-xs font-semibold",
                      p.featured ? "bg-primary-foreground/10" : "bg-muted",
                    )}
                  >
                    <span className="flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5 shrink-0" /> {p.bestFor}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <Timer className="h-3.5 w-3.5 shrink-0" /> {p.reportsIn}
                    </span>
                  </div>

                  <ul className="mt-5 space-y-2.5 text-sm">
                    {p.highlights.map((h) => (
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
                  </ul>

                  <div className="mt-auto flex items-end justify-between gap-3 pt-7">
                    <div>
                      <p className="text-2xl font-extrabold">₹{p.price}</p>
                      <p
                        className={cn(
                          "text-xs line-through",
                          p.featured ? "text-primary-foreground/60" : "text-muted-foreground",
                        )}
                      >
                        ₹{p.mrp} · {p.parameters} tests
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

/**
 * Top banner: the picture fills the banner from the right; the heading sits on its empty left side, over a soft
 * fade so the text stays readable whatever the picture. Swap the picture in src/assets/packages-banner.jpg.
 */
function PackagesBanner() {
  return (
    <section className="mesh-hero border-b border-border">
      <div className="container-page pt-6 pb-10 lg:pb-12">
        <nav className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
          <Link to="/" className="hover:text-primary">
            Home
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <span className="text-primary">Full body checkup</span>
        </nav>

        <div className="relative mt-5 overflow-hidden rounded-[1.75rem] bg-primary-deep shadow-[var(--shadow-lift)]">
          <img
            src={packagesBanner}
            alt="Full body health checkup with free home sample collection"
            className="absolute inset-0 h-full w-full object-cover object-right"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-primary-deep via-primary-deep/85 to-transparent sm:via-primary-deep/60 lg:via-primary-deep/30" />

          <div className="relative z-10 flex min-h-[340px] max-w-xl flex-col justify-center px-6 py-10 sm:min-h-[380px] sm:px-10 lg:px-14">
            <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-primary-foreground/15 px-3 py-1 text-[11px] font-bold tracking-wide text-primary-foreground uppercase">
              <Sparkles className="h-3.5 w-3.5" /> Health packages
            </span>
            <h1 className="text-balance-tight mt-4 text-3xl leading-[1.1] font-extrabold text-primary-foreground sm:text-4xl lg:text-5xl">
              Full body health checkups designed by our pathologists
            </h1>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-primary-foreground/80 sm:text-base">
              Every package is built around a life stage, reviewed by our medical board, with a free consultation to walk you through your results.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-semibold text-primary-foreground/90">
              <span className="flex items-center gap-1.5">
                <Home className="h-3.5 w-3.5" /> Free home sample collection
              </span>
              <span className="flex items-center gap-1.5">
                <FileText className="h-3.5 w-3.5" /> Reports within 24 hours
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
