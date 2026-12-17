import { useEffect, useState } from "react";
import { CheckCircle2, Circle, ScanLine, TestTube2 } from "lucide-react";
import { cn } from "@/lib/utils";

export type OrderTube = {
  id: string;
  tubeType: string;
  quantity: number;
  label: string | null;
  collected: boolean;
  collectedAt: string | null;
  orderItemIds: string[];
  items: { orderItemId: string; name: string }[];
};
export type OrderTubesResponse = {
  items: OrderTube[];
  orderItems: { orderItemId: string; name: string; tubeCount: number; collected: boolean }[];
};

function when(iso: string | null) {
  return iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
}

/** Admin / lab booking page: the booking's sample tubes, tube-wise, with a label box to match a scanned tube. */
export function OrderTubesList({ load }: { load: () => Promise<OrderTubesResponse> }) {
  const [data, setData] = useState<OrderTubesResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [scan, setScan] = useState("");

  useEffect(() => {
    load()
      .then(setData)
      .catch(() => setFailed(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (failed) return <p className="mt-2 text-xs text-destructive">Couldn't load the tubes.</p>;
  if (!data) return <div className="mt-2 h-10 animate-pulse rounded-lg bg-muted" />;
  if (data.items.length === 0) return <p className="mt-2 text-xs text-muted-foreground">No tubes recorded yet.</p>;

  const q = scan.trim().toLowerCase();
  const match = q ? data.items.find((t) => t.label?.toLowerCase() === q) : undefined;
  const uncovered = data.orderItems.filter((l) => !l.collected);

  return (
    <div className="mt-2 space-y-2">
      <label className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2">
        <ScanLine className="h-4 w-4 shrink-0 text-primary" />
        <input
          value={scan}
          onChange={(e) => setScan(e.target.value)}
          placeholder="Scan or type a tube label to match it"
          aria-label="Tube label"
          className="w-full bg-transparent text-xs focus:outline-none"
        />
        {q ? (
          <span className={cn("shrink-0 text-[11px] font-bold", match ? "text-success" : "text-destructive")}>
            {match ? "✓ Matches this booking" : "Not on this booking"}
          </span>
        ) : null}
      </label>
      {data.items.map((t) => (
        <div
          key={t.id}
          className={cn(
            "rounded-lg bg-muted px-3 py-2 text-xs",
            match?.id === t.id && "ring-2 ring-success",
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-extrabold">
              <TestTube2 className="h-3.5 w-3.5 text-primary" />
              {t.tubeType} × {t.quantity}
              {t.label ? <span className="font-mono font-semibold text-muted-foreground">#{t.label}</span> : null}
            </span>
            <span className={cn("flex items-center gap-1 font-semibold", t.collected ? "text-success" : "text-muted-foreground")}>
              {t.collected ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Circle className="h-3.5 w-3.5" />}
              {t.collected ? `Collected ${when(t.collectedAt)}` : "Not collected"}
            </span>
          </div>
          <p className="mt-1 text-muted-foreground">For: {t.items.map((i) => i.name).join(", ") || "—"}</p>
        </div>
      ))}
      {uncovered.length ? (
        <p className="text-[11px] font-semibold text-warning">No collected tube yet for: {uncovered.map((l) => l.name).join(", ")}</p>
      ) : null}
    </div>
  );
}
