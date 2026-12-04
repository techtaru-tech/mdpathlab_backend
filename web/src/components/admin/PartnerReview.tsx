import { useState } from "react";
import { AlertTriangle, FileText } from "lucide-react";
import { ActionButton } from "@/components/ui-kit/ActionButton";
import { apiFileUrl } from "@/lib/api";
import type { AdminPartnerDetail, PartnerDecision } from "@/lib/admin-partners-api";

// The parts of a doctor / clinic page that admin and the partner's lab share: details, documents, the
// approve / reject / suspend / reactivate buttons and the history.

const DECISIONS: Record<PartnerDecision, { label: string; needsReason: boolean; variant: "navy" | "outline" }> = {
  approve: { label: "Approve", needsReason: false, variant: "navy" },
  reject: { label: "Reject", needsReason: true, variant: "outline" },
  suspend: { label: "Suspend", needsReason: true, variant: "outline" },
  reactivate: { label: "Reactivate", needsReason: true, variant: "navy" },
};

// Mirrors the server's transition table (partner-status.ts); the server re-checks every decision.
const AVAILABLE: Record<string, PartnerDecision[]> = {
  PENDING: ["approve", "reject"],
  APPROVED: ["suspend"],
  SUSPENDED: ["reactivate"],
};

export const fmtDateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

export function PartnerDecisions({
  partner,
  decide,
  onChange,
}: {
  partner: AdminPartnerDetail;
  decide: (id: string, decision: PartnerDecision, reason?: string) => Promise<AdminPartnerDetail>;
  onChange: (p: AdminPartnerDetail) => void;
}) {
  const available = AVAILABLE[partner.status] ?? [];
  const [pending, setPending] = useState<PartnerDecision | null>(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  if (available.length === 0) return null;

  async function confirm() {
    if (!pending) return;
    if (DECISIONS[pending].needsReason && reason.trim().length < 3) {
      setError("Please give a reason");
      return;
    }
    setSaving(true);
    setError("");
    try {
      onChange(await decide(partner.id, pending, reason.trim() || undefined));
      setPending(null);
      setReason("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the decision");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="flex flex-wrap gap-2">
        {available.map((d) => (
          <ActionButton key={d} size="sm" variant={pending === d ? "navy" : DECISIONS[d].variant} onClick={() => setPending(d)} disabled={saving}>
            {DECISIONS[d].label}
          </ActionButton>
        ))}
      </div>
      {pending ? (
        <div className="mt-4 space-y-3">
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            placeholder={DECISIONS[pending].needsReason ? "Reason (required — the applicant sees this)" : "Note (optional)"}
            className="w-full rounded-lg border border-border bg-muted p-3 text-sm focus:outline-none"
          />
          <div className="flex items-center gap-2">
            <ActionButton size="sm" variant="primary" onClick={confirm} disabled={saving}>
              {saving ? "Saving…" : `Confirm: ${DECISIONS[pending].label}`}
            </ActionButton>
            <button type="button" onClick={() => setPending(null)} className="text-sm font-semibold text-muted-foreground hover:underline">
              Cancel
            </button>
          </div>
        </div>
      ) : null}
      {error ? <p className="mt-2 text-sm font-semibold text-destructive">{error}</p> : null}
    </div>
  );
}

/** Professional / clinic details and the uploaded documents, side by side. */
export function PartnerProfileCards({ partner }: { partner: AdminPartnerDetail }) {
  const isDoctor = partner.type === "DOCTOR";
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <ReviewCard title={isDoctor ? "Professional details" : "Clinic details"}>
        {isDoctor && partner.doctorProfile ? (
          <Rows
            rows={[
              ["Name", partner.doctorProfile.fullName],
              ["Medical council", partner.doctorProfile.medicalCouncil],
              ["Registration no.", partner.doctorProfile.registrationNumber],
              ["Registration year", partner.doctorProfile.registrationYear ? String(partner.doctorProfile.registrationYear) : null],
              ["Qualification", partner.doctorProfile.qualification],
              ["Specialisation", partner.doctorProfile.specialization],
              ["City / pincode", `${partner.doctorProfile.city} · ${partner.doctorProfile.pincode}`],
            ]}
          />
        ) : !isDoctor && partner.clinicProfile ? (
          <Rows
            rows={[
              ["Name", partner.clinicProfile.clinicName],
              ["Type", partner.clinicProfile.clinicType.label],
              ["Registration no.", partner.clinicProfile.registrationNumber],
              ["Registering authority", partner.clinicProfile.registrationAuthority],
              ["GSTIN", partner.clinicProfile.gstin],
              ["Address", partner.clinicProfile.address],
              ["City / state / pincode", [partner.clinicProfile.city, partner.clinicProfile.state, partner.clinicProfile.pincode].filter(Boolean).join(" · ")],
              ["Contact person", [partner.clinicProfile.contactPersonName, partner.clinicProfile.contactPersonDesignation].filter(Boolean).join(", ")],
            ]}
          />
        ) : (
          <p className="text-sm text-muted-foreground">Details not saved yet.</p>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          Submitted {fmtDateTime(partner.submittedAt)} · declaration accepted {fmtDateTime(partner.declarationAcceptedAt)}
        </p>
      </ReviewCard>

      <ReviewCard title="Documents">
        {partner.missingDocuments.length > 0 ? (
          <p className="mb-3 flex items-start gap-1.5 text-xs font-semibold text-warning">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Missing: {partner.missingDocuments.join(", ")}
          </p>
        ) : null}
        {partner.documents.length === 0 ? (
          <p className="text-sm text-muted-foreground">No documents uploaded.</p>
        ) : (
          <ul className="space-y-2">
            {partner.documents.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-2 text-sm">
                <a href={apiFileUrl(d.fileUrl)} target="_blank" rel="noreferrer" className={d.removedAt ? "flex min-w-0 items-center gap-1.5 text-muted-foreground line-through" : "flex min-w-0 items-center gap-1.5 font-semibold text-primary hover:underline"}>
                  <FileText className="h-4 w-4 shrink-0" />
                  <span className="truncate">{d.label}</span>
                </a>
                <span className="shrink-0 text-xs text-muted-foreground">{d.removedAt ? `removed ${fmtDateTime(d.removedAt)}` : fmtDateTime(d.uploadedAt)}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          Asked for: {partner.requirements.map((r) => `${r.label}${r.level === "MANDATORY" ? " (required)" : ""}`).join(", ") || "—"}
        </p>
      </ReviewCard>
    </div>
  );
}

export function PartnerHistory({ partner }: { partner: AdminPartnerDetail }) {
  return (
    <ReviewCard title="History">
      <ul className="space-y-2.5">
        {partner.events.map((e) => (
          <li key={e.id} className="text-sm">
            <span className="font-semibold">{e.event.replace(/_/g, " ").toLowerCase()}</span>
            {e.fromStatus && e.toStatus ? <span className="text-muted-foreground"> · {e.fromStatus} → {e.toStatus}</span> : null}
            <span className="text-muted-foreground"> · {e.actorType === "ADMIN" || e.actorType === "LAB" ? (e.actorLabel ?? e.actorType.toLowerCase()) : e.actorType.toLowerCase()} · {fmtDateTime(e.createdAt)}</span>
            {e.reason ? <p className="text-xs text-foreground/80">Reason: {e.reason}</p> : null}
          </li>
        ))}
      </ul>
    </ReviewCard>
  );
}

export function ReviewCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <h2 className="mb-3 text-sm font-extrabold tracking-wide text-muted-foreground uppercase">{title}</h2>
      {children}
    </div>
  );
}

function Rows({ rows }: { rows: [string, string | null][] }) {
  return (
    <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-1.5 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="font-semibold break-words">{v || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}
