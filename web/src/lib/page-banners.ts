import packagesBanner from "@/assets/packages-banner.jpg";
import contactBanner from "@/assets/contact-banner.jpg";
import { apiFileUrl } from "@/lib/api";
import { useSiteSettings } from "@/lib/site-settings";

/**
 * The website pages with a picture banner at the top. Admin can replace any of them (Admin → Settings → Website
 * Banners, saved as SiteSetting.pageBanners); otherwise the built-in picture below is shown.
 */
export const PAGE_BANNERS = [
  { key: "tests", label: "Lab tests", path: "/tests", image: "/banners/tests.jpg" },
  { key: "packages", label: "Health packages", path: "/packages", image: packagesBanner },
  { key: "radiology", label: "X-Ray, Scans & MRI", path: "/radiology", image: "/banners/radiology.jpg" },
  { key: "home-visit", label: "Home visit", path: "/home-visit", image: "/banners/home-visit.jpg" },
  { key: "lifestyle-disorders", label: "Lifestyle disorders", path: "/lifestyle-disorders", image: "/banners/lifestyle-disorders.jpg" },
  { key: "about", label: "About us", path: "/about", image: "/banners/about.jpg" },
  { key: "blog", label: "Blog", path: "/blog", image: "/banners/blog.jpg" },
  { key: "careers", label: "Careers", path: "/careers", image: "/banners/careers.jpg" },
  { key: "franchise", label: "Franchise", path: "/franchise", image: "/banners/franchise.jpg" },
  { key: "contact", label: "Contact", path: "/contact", image: contactBanner },
] as const;

export type PageBannerKey = (typeof PAGE_BANNERS)[number]["key"];

export const defaultPageBanner = (key: PageBannerKey) => PAGE_BANNERS.find((b) => b.key === key)!.image;

/** The page's banner: admin's upload if there is one, else the built-in picture. */
export function usePageBanner(key: PageBannerKey): string {
  const settings = useSiteSettings();
  const custom = (settings as { pageBanners?: Record<string, string> | null } | null)?.pageBanners?.[key];
  return custom ? apiFileUrl(custom) : defaultPageBanner(key);
}
