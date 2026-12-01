import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { catalogueApi } from "@/lib/catalogue";
import { useSelectedCity } from "@/lib/selectedCity";
import { Hero } from "@/components/sections/Hero";
import { ServiceCategories } from "@/components/sections/ServiceCategories";
import { PopularTests } from "@/components/sections/PopularTests";
import { HealthPackages } from "@/components/sections/HealthPackages";
import { WhyChooseUs } from "@/components/sections/WhyChooseUs";
import { HealthConcerns } from "@/components/sections/HealthConcerns";
import { HowItWorks } from "@/components/sections/HowItWorks";
import { TrustIndicators } from "@/components/sections/TrustIndicators";
// Doctor testimonials section is switched off for now (placeholder content) — see WhyChooseMdPathLabs below.
// import { DoctorRecommendation } from "@/components/sections/DoctorRecommendation";
import { WhyChooseMdPathLabs } from "@/components/sections/WhyChooseMdPathLabs";
import { Certifications } from "@/components/sections/Certifications";
import { Offers } from "@/components/sections/Offers";
import { BlogHighlights } from "@/components/sections/BlogHighlights";
import { Reviews } from "@/components/sections/Reviews";
import { Faq } from "@/components/sections/Faq";
import { AppDownload } from "@/components/sections/AppDownload";

const title = "MD Path Lab — NABL Accredited Lab Tests at Home";
const description =
  "Book 4,500+ lab tests and full body health packages with free home sample collection, same-day NABL-accredited reports and a free doctor consultation.";

// Matches the card count the original static homepage arrays shipped with — the homepage design
// was built around exactly this many cards, so the live query preserves it rather than dumping
// every active Test/Package onto the page.
const POPULAR_TESTS_LIMIT = 8;
const HEALTH_PACKAGES_LIMIT = 4;

/** The home page packages: the featured ones (admin marks the most booked) — or, if none are featured, the first few. */
function homePackages<P extends { featured?: boolean }>(all: P[]): P[] {
  const featured = all.filter((p) => p.featured);
  return featured.length
    ? featured.slice(0, HEALTH_PACKAGES_LIMIT)
    : all.slice(0, HEALTH_PACKAGES_LIMIT);
}

export const Route = createFileRoute("/")({
  loader: async () => {
    const [tests, packages] = await Promise.all([
      catalogueApi.listTests().catch(() => []),
      catalogueApi.listPackages().catch(() => []),
    ]);
    return {
      tests: tests.slice(0, POPULAR_TESTS_LIMIT),
      packages: homePackages(packages),
      totalTestsCount: tests.length,
    };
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
  component: Index,
});

function Index() {
  const loaderData = Route.useLoaderData();

  // Loader data is fetched without a city (SSR has no access to the client's saved selection),
  // so once the header's selected city resolves client-side, refetch city-filtered results —
  // same after-hydration-swap pattern as tests.index.tsx/packages.index.tsx.
  const { city } = useSelectedCity();
  const [data, setData] = useState(loaderData);
  useEffect(() => {
    if (!city) return;
    let cancelled = false;
    Promise.all([
      catalogueApi.listTests(city.id).catch(() => []),
      catalogueApi.listPackages(city.id).catch(() => []),
    ]).then(([tests, packages]) => {
      if (cancelled) return;
      setData({
        tests: tests.slice(0, POPULAR_TESTS_LIMIT),
        packages: homePackages(packages),
        totalTestsCount: tests.length,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [city]);

  const { tests, packages, totalTestsCount } = data;
  return (
    <>
      <Hero packages={packages} />
      <ServiceCategories />
      <PopularTests tests={tests} totalTestsCount={totalTestsCount} />
      <HealthPackages packages={packages} />
      <WhyChooseUs />
      <HealthConcerns />
      <HowItWorks />
      <TrustIndicators />
      {/* <DoctorRecommendation /> — switched off; the lab's own "Why choose MD Path Labs?" points instead */}
      <WhyChooseMdPathLabs />
      <Certifications />
      <Offers />
      <BlogHighlights />
      <Reviews />
      <Faq />
      <AppDownload />
    </>
  );
}
