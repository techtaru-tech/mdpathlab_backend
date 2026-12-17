import { Plus, Trash2 } from "lucide-react";

export const TUBE_TYPES = ["EDTA", "SST", "Fluoride", "Citrate", "Heparin", "Plain", "Urine container"] as const;
export type TubeSpec = { tubeType: string; quantity: number };

/**
 * Admin → catalogue: which sample tubes this test / package needs. The phlebotomist app starts each booking with
 * these tubes (the same tube type shared across tests). `emptyHint` says what happens when the list is empty.
 */
export function TubesEditor({ value, onChange, emptyHint }: { value: TubeSpec[]; onChange: (v: TubeSpec[]) => void; emptyHint: string }) {
  const unused = TUBE_TYPES.filter((t) => !value.some((v) => v.tubeType === t));
  const set = (i: number, patch: Partial<TubeSpec>) => onChange(value.map((v, n) => (n === i ? { ...v, ...patch } : v)));
  return (
    <div className="grid gap-2 text-xs font-semibold text-muted-foreground sm:col-span-2">
      <span>
        Sample tubes <span className="font-normal">(the phlebotomist app starts every booking with these)</span>
      </span>
      {value.length === 0 ? <p className="rounded-lg bg-muted px-3 py-2.5 font-normal">{emptyHint}</p> : null}
      {value.map((t, i) => (
        <div key={i} className="flex items-center gap-2">
          <select
            value={t.tubeType}
            onChange={(e) => set(i, { tubeType: e.target.value })}
            className="h-10 flex-1 rounded-lg border border-border bg-muted px-3 text-sm font-semibold text-foreground focus:outline-none"
          >
            {[t.tubeType, ...unused].map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1.5">
            ×
            <input
              type="number"
              min={1}
              max={10}
              value={t.quantity}
              onChange={(e) => set(i, { quantity: Math.min(10, Math.max(1, Number(e.target.value) || 1)) })}
              aria-label={`${t.tubeType} count`}
              className="h-10 w-16 rounded-lg border border-border bg-muted px-2 text-sm text-foreground focus:outline-none"
            />
          </label>
          <button
            type="button"
            onClick={() => onChange(value.filter((_, n) => n !== i))}
            aria-label={`Remove ${t.tubeType}`}
            className="grid h-10 w-10 place-items-center rounded-lg border border-border text-destructive hover:bg-destructive/10"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      ))}
      {unused.length ? (
        <button
          type="button"
          onClick={() => onChange([...value, { tubeType: unused[0]!, quantity: 1 }])}
          className="flex w-fit items-center gap-1.5 text-xs font-bold text-primary hover:underline"
        >
          <Plus className="h-3.5 w-3.5" /> Add tube
        </button>
      ) : null}
    </div>
  );
}
