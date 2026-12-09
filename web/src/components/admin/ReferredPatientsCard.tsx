import { useEffect, useState } from "react";

export type ReferredPatient = {
  userId: string;
  name: string | null;
  phone: string;
  source: string;
  status: "ACTIVE" | "DISPUTED" | "REVOKED";
  enabled: boolean;
  boundAt: string;
  bookings: number;
};

/** On/off switch for one patient's referral (off = the doctor / clinic earns nothing on their next bookings). */
export function ReferralSwitch({ enabled, busy, onToggle }: { enabled: boolean; busy?: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      disabled={busy}
      onClick={onToggle}
      title={enabled ? "Referral on — click to turn off" : "Referral off — click to turn on"}
      className="inline-flex items-center gap-2 text-xs font-bold disabled:opacity-50"
    >
      <span className={`relative h-5 w-9 rounded-full transition-colors ${enabled ? "bg-success" : "bg-muted-foreground/40"}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${enabled ? "left-[18px]" : "left-0.5"}`} />
      </span>
      <span className={enabled ? "text-success" : "text-muted-foreground"}>{enabled ? "On" : "Off"}</span>
    </button>
  );
}

/**
 * Doctor / clinic page (admin and lab): patients who came through this partner's QR or link, each with an on/off
 * switch. Turning one off stops commission on that patient's bookings from then on; earlier bookings are unchanged.
 */
export function ReferredPatientsCard({
  load,
  setEnabled,
}: {
  load: () => Promise<ReferredPatient[]>;
  setEnabled: (userId: string, enabled: boolean) => Promise<unknown>;
}) {
  const [rows, setRows] = useState<ReferredPatient[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    load()
      .then(setRows)
      .catch(() => setError("Couldn't load referred patients"));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per page
  }, []);

  async function toggle(r: ReferredPatient) {
    const next = !r.enabled;
    if (!next && !window.confirm(`Turn off referral for ${r.name || r.phone}? Their bookings from now on won't earn this doctor / clinic a commission.`)) return;
    setBusy(r.userId);
    setError(null);
    try {
      await setEnabled(r.userId, next);
      setRows((all) => all?.map((x) => (x.userId === r.userId ? { ...x, enabled: next, status: next ? "ACTIVE" : "REVOKED" } : x)) ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <p className="text-xs text-muted-foreground">
        Patients who joined through this doctor / clinic's QR or link. Turn a referral off and that patient's bookings from now on earn no
        commission (earlier bookings stay as they were).
      </p>
      {error ? <p className="mt-2 text-xs font-semibold text-destructive">{error}</p> : null}
      {!rows ? (
        <p className="mt-3 text-sm text-muted-foreground">{error ? "" : "Loading…"}</p>
      ) : rows.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">No patients have joined through this doctor / clinic yet.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="py-2 pr-3 font-semibold">Patient</th>
                <th className="py-2 pr-3 font-semibold">Joined via</th>
                <th className="py-2 pr-3 font-semibold">Joined</th>
                <th className="py-2 pr-3 font-semibold">Bookings</th>
                <th className="py-2 font-semibold">Referral</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.userId} className="border-t border-border">
                  <td className="py-2 pr-3">
                    <p className="font-semibold">{r.name || "(no name)"}</p>
                    <p className="text-xs text-muted-foreground">{r.phone}</p>
                  </td>
                  <td className="py-2 pr-3 text-muted-foreground">{r.source.toLowerCase()}</td>
                  <td className="py-2 pr-3 whitespace-nowrap text-muted-foreground">{new Date(r.boundAt).toLocaleDateString("en-IN")}</td>
                  <td className="py-2 pr-3">{r.bookings}</td>
                  <td className="py-2">
                    <ReferralSwitch enabled={r.enabled} busy={busy === r.userId} onToggle={() => toggle(r)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
