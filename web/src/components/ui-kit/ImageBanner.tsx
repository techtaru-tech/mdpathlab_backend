import { useEffect, useRef } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronRight, Sparkles, type LucideIcon } from "lucide-react";

/**
 * Page-top banner: the picture fills the banner from the right; the heading, text and highlights sit on its empty
 * left side over a soft fade, so they stay readable on any picture. Used by the packages and contact pages.
 */
export function ImageBanner({
  crumb,
  eyebrow,
  title,
  description,
  image,
  alt,
  highlights = [],
  onImageError,
}: {
  crumb: string;
  eyebrow: string;
  title: string;
  description: string;
  image: string;
  alt: string;
  highlights?: { icon: LucideIcon; label: string; href?: string }[];
  /** Called when the picture can't be loaded (e.g. not uploaded yet). */
  onImageError?: (() => void) | undefined;
}) {
  const imgRef = useRef<HTMLImageElement>(null);
  // An error that happened before hydration never reaches onError — check once on mount.
  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth === 0) onImageError?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <section className="mesh-hero border-b border-border">
      <div className="container-page pt-6 pb-10 lg:pb-12">
        <nav className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
          <Link to="/" className="hover:text-primary">
            Home
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <span className="text-primary">{crumb}</span>
        </nav>

        <div className="relative mt-5 overflow-hidden rounded-[1.75rem] bg-primary-deep shadow-[var(--shadow-lift)]">
          <img ref={imgRef} src={image} alt={alt} onError={onImageError} className="absolute inset-0 h-full w-full object-cover object-right" />
          <div className="absolute inset-0 bg-gradient-to-r from-primary-deep via-primary-deep/85 to-transparent sm:via-primary-deep/60 lg:via-primary-deep/30" />

          <div className="relative z-10 flex min-h-[340px] max-w-xl flex-col justify-center px-6 py-10 sm:min-h-[380px] sm:px-10 lg:px-14">
            <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-primary-foreground/15 px-3 py-1 text-[11px] font-bold tracking-wide text-primary-foreground uppercase">
              <Sparkles className="h-3.5 w-3.5" /> {eyebrow}
            </span>
            <h1 className="text-balance-tight mt-4 text-3xl leading-[1.1] font-extrabold text-primary-foreground sm:text-4xl lg:text-5xl">{title}</h1>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-primary-foreground/80 sm:text-base">{description}</p>
            {highlights.length ? (
              <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-semibold text-primary-foreground/90">
                {highlights.map((h) =>
                  h.href ? (
                    <a key={h.label} href={h.href} className="flex items-center gap-1.5 hover:underline">
                      <h.icon className="h-3.5 w-3.5" /> {h.label}
                    </a>
                  ) : (
                    <span key={h.label} className="flex items-center gap-1.5">
                      <h.icon className="h-3.5 w-3.5" /> {h.label}
                    </span>
                  ),
                )}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
