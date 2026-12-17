import { createFileRoute, Link } from "@tanstack/react-router";
import { RichText } from "@/components/RichText";
import { useEffect, useMemo, useState } from "react";
import { PriceSortSelect, sortByPrice, type PriceSort } from "@/components/PriceSortSelect";
import { z } from "zod";
import { Clock, Droplets, Package, Search, Utensils, X } from "lucide-react";
import { catalogueApi } from "@/lib/catalogue";
import { rankBySearch } from "@/lib/search";
import type { Pkg } from "@/data/site";
import { useSelectedCity } from "@/lib/selectedCity";
import { PageHero } from "@/components/ui-kit/PageHero";
import { RevealGroup, RevealItem } from "@/components/ui-kit/Reveal";

const title = "Book Lab Tests Online — MD Path Lab";
const description =
  "Browse 4,500+ pathology and radiology tests with transparent pricing, free home sample collection and NABL-accredited same-day reports.";

export const Route = createFileRoute("/tests/")({
  // `category` is set by the header's health-concern quick links (e.g. /tests?category=heart-health);
  // `search` is set by the homepage search bar (e.g. /tests?search=thyroid) — both optional so a
  // plain /tests visit (neither chosen) still works exactly as before.
  validateSearch: z.object({ category: z.string().optional(), search: z.string().optional() }),
  loader: async () => {
    const [tests, categories] = await Promise.all([
      catalogueApi.listTests(),
      catalogueApi.listCategories(),
    ]);
    return { tests, categories };
  },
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
  component: TestsPage,
});

const filters = ["All tests", "Same day", "No fasting", "Under ₹500"];

function TestsPage() {
  const { tests: loaderTests, categories } = Route.useLoaderData();
  const { category: categorySlug, search: searchParam } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [query, setQuery] = useState(searchParam ?? "");
  const [filter, setFilter] = useState(filters[0]);
  const [sort, setSort] = useState<PriceSort>("");

  // The homepage search bar navigates here with ?search=<query> — keep the input in sync if the
  // URL param changes (e.g. searching again from the header while already on this page).
  useEffect(() => {
    setQuery(searchParam ?? "");
  }, [searchParam]);

  // Loader data is fetched without a city (SSR has no access to the client's saved selection),
  // so once the header's selected city resolves client-side, refetch with its price overrides
  // applied — same after-hydration-swap pattern as useCityCount/useSiteStats.
  const { city } = useSelectedCity();
  const [allTests, setAllTests] = useState(loaderTests);
  // Packages too, so a search like "full body" or "thyroid" also shows the packages that cover it.
  const [allPackages, setAllPackages] = useState<Pkg[]>([]);
  useEffect(() => {
    let cancelled = false;
    catalogueApi
      .listPackages(city?.id)
      .then((rows) => {
        if (!cancelled) setAllPackages(rows);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [city]);
  useEffect(() => {
    if (!city) return;
    let cancelled = false;
    catalogueApi
      .listTests(city.id)
      .then((rows) => {
        if (!cancelled) setAllTests(rows);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [city]);

  const activeCategoryName = categorySlug
    ? (categories.find((c) => c.slug === categorySlug)?.name ?? categorySlug)
    : null;

  const results = useMemo(() => {
    const filtered = allTests.filter((t) => {
      const matchCategory = !categorySlug || t.category?.slug === categorySlug;
      const matchFilter =
        filter === "Same day"
          ? t.reportsIn === "Same day"
          : filter === "No fasting"
            ? t.fasting === "Not required"
            : filter === "Under ₹500"
              ? t.price < 500
              : true;
      return matchCategory && matchFilter;
    });
    // Forgiving, ranked search (lib/search.ts): "vit d", "cbc", "sugar", "thyriod" all find the right tests.
    return sortByPrice(
      rankBySearch(filtered, query, (t) => ({
        title: t.name,
        category: t.category?.name,
        extra: [...(t.parametersCovered ?? []), t.sampleType, t.tag],
      })),
      sort,
    );
  }, [allTests, categorySlug, query, filter, sort]);

  const matchingPackages = useMemo(
    () =>
      query.trim()
        ? rankBySearch(allPackages, query, (p) => ({
            title: p.name,
            extra: [p.subtitle, p.bestFor, ...(p.includedItems ?? []), ...p.highlights],
          })).slice(0, 4)
        : [],
    [allPackages, query],
  );

  return (
    <>
      <PageHero
        banner="tests"
        alt="Lab technician processing blood samples in an MD Path Lab laboratory"
        crumb="Lab tests"
        eyebrow="Pathology & radiology"
        title="Book any lab test with free home sample collection"
        description="Every test is processed in our own NABL-accredited laboratories and verified by an MD Pathologist before the report reaches you."
      />

      <section className="py-12 lg:py-16">
        <div className="container-page">
          <div className="surface-card flex flex-col gap-3 p-3 lg:flex-row lg:items-center">
            <div className="flex min-w-0 flex-1 items-center gap-3 rounded-xl bg-muted px-4 py-3">
              <Search className="h-5 w-5 shrink-0 text-primary" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search tests"
                placeholder="Search a test, e.g. Thyroid, Vitamin D…"
                className="w-full min-w-0 bg-transparent text-sm font-medium placeholder:text-muted-foreground focus:outline-none"
              />
            </div>
            <div className="no-scrollbar flex gap-2 overflow-x-auto">
              {filters.map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={
                    "shrink-0 rounded-full px-4 py-2 text-xs font-bold transition-colors " +
                    (filter === f
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-foreground/70 hover:text-primary")
                  }
                >
                  {f}
                </button>
              ))}
            </div>
            <PriceSortSelect value={sort} onChange={setSort} />
          </div>

          {activeCategoryName ? (
            <div className="mt-6 flex items-center gap-2">
              <span className="flex items-center gap-1.5 rounded-full bg-primary-soft px-3.5 py-1.5 text-xs font-bold text-primary">
                {activeCategoryName}
                <button
                  type="button"
                  onClick={() => navigate({ search: {} })}
                  aria-label="Clear category filter"
                  className="rounded-full p-0.5 hover:bg-primary/15"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            </div>
          ) : null}

          {matchingPackages.length > 0 ? (
            <div className="mt-6">
              <p className="text-sm font-extrabold">Health packages that match</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {matchingPackages.map((p) => (
                  <Link
                    key={p.slug}
                    to="/packages/$slug"
                    params={{ slug: p.slug }}
                    className="catalogue-card flex items-start gap-3 p-4"
                  >
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-secondary-soft text-secondary">
                      <Package className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm leading-snug font-bold">
                        <RichText text={p.name} rich={p.nameRich} lightRest />
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {p.parameters} parameters ·{" "}
                        <span className="font-bold text-primary">₹{p.price}</span>
                      </span>
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          ) : null}

          <p className="mt-4 text-sm font-semibold text-muted-foreground">
            {results.length === allTests.length
              ? `${allTests.length} tests`
              : `${results.length} ${results.length === 1 ? "test" : "tests"}${filter !== filters[0] ? ` · ${(filter ?? "").toLowerCase()}` : ""}${query.trim() ? ` · matching “${query.trim()}”` : ""}${activeCategoryName ? ` · ${activeCategoryName}` : ""} (out of ${allTests.length})`}
          </p>

          <RevealGroup className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {results.map((t) => (
              <RevealItem key={t.slug}>
                <Link
                  to="/tests/$slug"
                  params={{ slug: t.slug }}
                  className="catalogue-card lift-on-hover group flex h-full flex-col p-6"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                      <Droplets className="h-5 w-5" />
                    </span>
                    {t.tag ? (
                      <span className="rounded-full bg-secondary-soft px-2.5 py-1 text-[10px] font-bold tracking-wide text-secondary uppercase">
                        {t.tag}
                      </span>
                    ) : null}
                  </div>
                  <h2 className="mt-5 text-base leading-snug font-bold">{t.name}</h2>
                  <p className="mt-2 text-xs font-semibold text-muted-foreground">
                    {t.parameters} {t.parameters === 1 ? "parameter" : "parameters"}
                  </p>
                  <div className="mt-4 space-y-2 border-t border-border pt-4 text-xs text-muted-foreground">
                    <p className="flex items-center gap-2">
                      <Clock className="h-3.5 w-3.5 shrink-0 text-primary" /> Reports {t.reportsIn}
                    </p>
                    <p className="flex items-center gap-2">
                      <Utensils className="h-3.5 w-3.5 shrink-0 text-primary" /> Fasting:{" "}
                      {t.fasting}
                    </p>
                  </div>
                  <div className="mt-auto flex items-end justify-between gap-3 pt-6">
                    <div>
                      <p className="text-xl font-extrabold text-primary">₹{t.price}</p>
                      <p className="text-xs text-muted-foreground line-through">₹{t.mrp}</p>
                    </div>
                    <span className="rounded-full bg-secondary px-4 py-2 text-xs font-bold text-secondary-foreground">
                      Book now
                    </span>
                  </div>
                </Link>
              </RevealItem>
            ))}
          </RevealGroup>

          {results.length === 0 ? (
            <p className="mt-10 text-center text-sm text-muted-foreground">
              {matchingPackages.length > 0
                ? "No single test matched — see the packages above."
                : "No tests matched your search. Try a different keyword, e.g. CBC, sugar, thyroid, vitamin D."}
            </p>
          ) : null}
        </div>
      </section>
    </>
  );
}
