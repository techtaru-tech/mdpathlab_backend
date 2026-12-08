import { useEffect, useMemo, useState } from "react";
import { Stethoscope, X } from "lucide-react";
import { rankBySearch } from "@/lib/search";
import { cn } from "@/lib/utils";

export type Referrer = { id: string; type: "DOCTOR" | "CLINIC"; name: string; phoneLast4: string };

/**
 * Optional "Referred by" on a booking admin or a lab makes: pick the doctor / clinic who sent the patient and they earn
 * their usual commission on this booking. Only approved partners are listed.
 */
export function ReferrerPicker({ load, value, onChange, className }: { load: () => Promise<Referrer[]>; value: string; onChange: (id: string) => void; className?: string }) {
  const [list, setList] = useState<Referrer[] | null>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    load()
      .then(setList)
      .catch(() => setList([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const picked = list?.find((r) => r.id === value) ?? null;
  const shown = useMemo(() => (list ? (q.trim() ? rankBySearch(list, q, (r) => ({ title: r.name, code: r.phoneLast4 })) : list).slice(0, 30) : []), [list, q]);
  const label = (r: Referrer) => `${r.name} · ${r.type === "DOCTOR" ? "Doctor" : "Clinic"} · ••${r.phoneLast4}`;

  return (
    <div className={cn("relative", className)}>
      <p className="text-xs font-bold text-muted-foreground">Referred by (optional)</p>
      {picked ? (
        <div className="mt-1 flex items-center justify-between gap-2 rounded-lg border border-primary/40 bg-primary-soft/40 px-3 py-2 text-sm font-semibold">
          <span className="flex items-center gap-2">
            <Stethoscope className="h-4 w-4 text-primary" />
            {label(picked)}
          </span>
          <button type="button" onClick={() => onChange("")} className="text-muted-foreground hover:text-foreground" aria-label="Remove referrer">
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <>
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            placeholder={list && list.length === 0 ? "No approved doctors or clinics yet" : "Search doctor / clinic / hospital"}
            disabled={list !== null && list.length === 0}
            className="mt-1 h-10 w-full rounded-lg border border-border bg-card px-3 text-sm focus:border-primary focus:outline-none"
          />
          {open && list && list.length > 0 ? (
            <ul className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-border bg-card shadow-lg">
              {shown.length === 0 ? (
                <li className="px-3 py-2 text-xs text-muted-foreground">No match</li>
              ) : (
                shown.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        onChange(r.id);
                        setQ("");
                        setOpen(false);
                      }}
                      className="w-full px-3 py-2 text-left text-sm hover:bg-muted"
                    >
                      {label(r)}
                    </button>
                  </li>
                ))
              )}
            </ul>
          ) : null}
        </>
      )}
      <p className="mt-1 text-[11px] text-muted-foreground">They earn their commission on this booking.</p>
    </div>
  );
}
