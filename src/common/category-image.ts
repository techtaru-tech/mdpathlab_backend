import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { absoluteImageUrl } from './image-url.js';

/**
 * Categories with bundled artwork: web/public/icons/categories/<slug>.png (and .svg). They ship with the website's
 * code, so they are on every server; files under /uploads are not (uploads are never in git), which is why the
 * app showed no category icons on a server where the seeded /uploads/categories/*.svg files were never copied.
 */
const BUNDLED_ICON_SLUGS = new Set([
  'allergy-intolerance',
  'cancer',
  'diabetes',
  'dna-test',
  'full-body-checkup',
  'heart',
  'hormone',
  'kidney',
  'liver',
  'pregnancy',
  'senior',
  'thyroid',
  'vitamins',
  'women',
]);

// An image admin uploaded (admin-categories.controller.ts names it <uuid>.<ext>) — always wins over the bundled icon.
const ADMIN_UPLOAD = /^\/uploads\/categories\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]+$/i;

const onDisk = (url: string) => url.startsWith('/uploads/') && existsSync(join(process.cwd(), url));

/** The website's origin: PUBLIC_API_URL without its /api suffix (the API sits under /api on the site). */
function siteBase(requestBase: string): string {
  const api = (process.env.PUBLIC_API_URL || requestBase).replace(/\/+$/, '');
  return api.replace(/\/api$/i, '');
}

/**
 * The absolute URL of a category's icon for the apps — always a file that exists, and a PNG where we have one
 * (mobile image widgets don't draw SVG):
 * admin's own upload → the bundled PNG for the slug → the stored image if it is on this server → the placeholder.
 */
export function categoryImageUrl(category: { slug: string; imageUrl: string | null }, requestBase: string): string {
  const stored = category.imageUrl?.trim() || null;
  if (stored && /^https?:\/\//i.test(stored)) return stored;
  if (stored && ADMIN_UPLOAD.test(stored) && onDisk(stored)) return absoluteImageUrl(stored, requestBase);
  if (BUNDLED_ICON_SLUGS.has(category.slug)) return `${siteBase(requestBase)}/icons/categories/${category.slug}.png?v=2`;
  if (stored && onDisk(stored)) return absoluteImageUrl(stored, requestBase);
  return absoluteImageUrl(null, requestBase);
}
