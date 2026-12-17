import { ArrowUpDown } from "lucide-react";
import { cn } from "@/lib/utils";

export type PriceSort = "" | "price-asc" | "price-desc";

/** Keeps the list's own order ("Recommended") unless the visitor picks a price order. */
export function sortByPrice<T extends { price: number }>(items: T[], sort: PriceSort): T[] {
  if (!sort) return items;
  return [...items].sort((a, b) => (sort === "price-asc" ? a.price - b.price : b.price - a.price));
}

export function PriceSortSelect({
  value,
  onChange,
  className,
}: {
  value: PriceSort;
  onChange: (v: PriceSort) => void;
  className?: string;
}) {
  return (
    <label
      className={cn("flex shrink-0 items-center gap-2 rounded-xl bg-muted px-3 py-2", className)}
    >
      <ArrowUpDown className="h-4 w-4 shrink-0 text-primary" />
      <span className="sr-only">Sort by</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as PriceSort)}
        aria-label="Sort by price"
        className="cursor-pointer bg-transparent text-xs font-bold text-foreground focus:outline-none"
      >
        <option value="">Sort: Recommended</option>
        <option value="price-asc">Price: Low to High</option>
        <option value="price-desc">Price: High to Low</option>
      </select>
    </label>
  );
}
