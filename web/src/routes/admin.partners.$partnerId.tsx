import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AlertTriangle, Building2 } from "lucide-react";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { ActionButton } from "@/components/ui-kit/ActionButton";
import { PartnerMouCard } from "@/components/admin/PartnerMouCard";
import { ReferredPatientsCard } from "@/components/admin/ReferredPatientsCard";
import { PartnerDecisions, PartnerHistory, PartnerProfileCards, ReviewCard as Card, fmtDateTime as fmt } from "@/components/admin/PartnerReview";
import { adminLabsApi, type AdminLab } from "@/lib/admin-api";
import { adminPartnersApi, type AdminAffiliation, type AdminPartnerDetail } from "@/lib/admin-partners-api";
import { PARTNER_STATUS_LABELS, PARTNER_STATUS_TONES } from "@/lib/partner-api";
import { ATTEMPT_LABELS, adminReferralsApi, type PartnerReferralSummary } from "@/lib/admin-referrals-api";

export const Route = createFileRoute("/admin/partners/$partnerId")({
  head: () => ({ meta: [{ title: "Doctor / Clinic — MD Path Lab Admin" }, { name: "robots", content: "noindex" }] }),
  component: AdminPartnerDetailPage,
});

function AdminPartnerDetailPage() {
  const { partnerId } = Route.useParams();
  const [partner, setPartner] = useState<AdminPartnerDetail | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    adminPartnersApi
      .get(partnerId)
      .then(setPartner)
      .catch((err) => setError(err instanceof Error ? err.message : "Couldn't load this partner"));
  }, [partnerId]);

  return (
    <AdminLayout activePath="/admin/partners">
      <Link to="/admin/partners" className="text-xs font-bold text-primary hover:underline">
        ← Doctors &amp; Clinics
      </Link>
      {error ? <p className="mt-4 text-sm font-semibold text-destructive">{error}</p> : null}
      {partner ? <Detail partner={partner} onChange={setPartner} /> : !error ? <p className="mt-4 text-sm text-muted-foreground">Loading…</p> : null}
    </AdminLayout>
  );
}

function Detail({ partner, onChange }: { partner: AdminPartnerDetail; onChange: (p: AdminPartnerDetail) => void }) {
  const isDoctor = partner.type === "DOCTOR";
  const affiliations = (isDoctor ? partner.doctorProfile?.affiliations : partner.clinicProfile?.affiliations) ?? [];

  return (
    <div className="mt-3 space-y-6">
      <AdminPageHeader
        title={partner.displayName || "(details not saved)"}
        description={`${isDoctor ? "Doctor" : "Clinic"} · +91 ${partner.phone}${partner.email ? ` · ${partner.email}` : ""} · registered ${fmt(partner.createdAt)}`}
        actions={<StatusBadge tone={PARTNER_STATUS_TONES[partner.status]}>{PARTNER_STATUS_LABELS[partner.status]}</StatusBadge>}
      />

      {partner.possibleDuplicates.length > 0 ? (
        <div className="rounded-2xl border border-warning/40 bg-warning/5 p-5 text-sm shadow-sm">
          <p className="flex items-center gap-1.5 font-bold text-warning">
            <AlertTriangle className="h-4 w-4" /> Possible duplicate accounts — check before deciding
          </p>
          <ul className="mt-2 space-y-1">
            {partner.possibleDuplicates.map((d) => (
              <li key={d.id}>
                <Link to="/admin/partners/$partnerId" params={{ partnerId: d.id }} className="font-semibold text-primary hover:underline">
                  {d.displayName || "(details not saved)"}
                </Link>
                <span className="text-muted-foreground">
                  {" "}
                  · {d.type === "DOCTOR" ? "Doctor" : "Clinic"} · {PARTNER_STATUS_LABELS[d.status]}
                  {d.registration ? ` · ${d.registration}` : ""} · same {d.matchedOn.join(" and ")}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <PartnerDecisions partner={partner} decide={adminPartnersApi.decide} onChange={onChange} />

      <ManagingLab partner={partner} onChange={onChange} />

      <PartnerProfileCards partner={partner} />

      <Card title={isDoctor ? "Clinics" : "Doctors"}>
        <Affiliations rows={affiliations} isDoctor={isDoctor} onChanged={() => adminPartnersApi.get(partner.id).then(onChange)} />
      </Card>

      <Card title="Commission MOU">
        <PartnerMouCard partnerId={partner.id} />
      </Card>

      <Card title="Referral code">
        <ReferralCodeCard partnerId={partner.id} approved={partner.status === "APPROVED"} />
      </Card>

      <Card title="Referred patients (QR / link)">
        <ReferredPatientsCard load={() => adminReferralsApi.partnerPatients(partner.id)} setEnabled={adminReferralsApi.setEnabled} />
      </Card>

      <PartnerHistory partner={partner} />
    </div>
  );
}

/**
 * The lab this doctor / clinic applied to: it reviews them, sets their MOU and pays their withdrawals.
 * Admin can move them to another lab, or take them over (no lab).
 */
function ManagingLab({ partner, onChange }: { partner: AdminPartnerDetail; onChange: (p: AdminPartnerDetail) => void }) {
  const [labs, setLabs] = useState<AdminLab[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    adminLabsApi
      .list()
      .then(setLabs)
      .catch(() => setLabs([]));
  }, []);

  async function change(labId: string) {
    const name = labId ? labs?.find((l) => l.id === labId)?.name.trim() : "MD Path Lab admin";
    if (!window.confirm(`Move ${partner.displayName ?? "this partner"} to ${name}? From now on they review the partner, set the MOU and pay the withdrawals.`)) return;
    setSaving(true);
    setError("");
    try {
      onChange(await adminPartnersApi.setLab(partner.id, labId || null));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't change the lab");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm">
      <Building2 className="h-5 w-5 shrink-0 text-primary" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-extrabold">Managed by {partner.lab ? partner.lab.name : "MD Path Lab admin"}</p>
        <p className="text-xs text-muted-foreground">
          {partner.lab ? "This lab reviews the application, sets the MOU and pays the withdrawals. You can still do all of it here." : "No lab chosen — admin manages this partner."}
        </p>
      </div>
      <select
        value={partner.lab?.id ?? ""}
        disabled={saving || labs === null}
        onChange={(e) => change(e.target.value)}
        className="h-10 rounded-lg border border-border bg-muted px-3 text-sm font-semibold focus:outline-none disabled:opacity-60"
      >
        <option value="">Admin (no lab)</option>
        {(labs ?? []).map((l) => (
          <option key={l.id} value={l.id}>
            {l.name.trim()}
          </option>
        ))}
      </select>
      {error ? <p className="w-full text-sm font-semibold text-destructive">{error}</p> : null}
    </div>
  );
}

function Affiliations({ rows, isDoctor, onChanged }: { rows: AdminAffiliation[]; isDoctor: boolean; onChanged: () => Promise<unknown> }) {
  const [error, setError] = useState("");

  async function act(id: string, decision: "approve" | "reject" | "end") {
    const reason = window.prompt(`Reason to ${decision} this affiliation`)?.trim();
    if (!reason) return;
    setError("");
    try {
      await adminPartnersApi.decideAffiliation(id, decision, reason);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't update the affiliation");
    }
  }

  if (rows.length === 0) return <p className="text-sm text-muted-foreground">None.</p>;
  return (
    <>
      <ul className="divide-y divide-border">
        {rows.map((a) => {
          const other = isDoctor ? a.clinic : a.doctor;
          const name = isDoctor ? a.clinic?.clinicName : a.doctor?.fullName;
          return (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
              <div>
                {other ? (
                  <Link to="/admin/partners/$partnerId" params={{ partnerId: other.partnerId }} className="font-semibold text-primary hover:underline">
                    {name}
                  </Link>
                ) : null}
                <span className="text-muted-foreground"> · {other?.city} · {a.status.toLowerCase()}</span>
              </div>
              <div className="flex gap-3 text-xs font-bold">
                {a.status === "REQUESTED" ? (
                  <>
                    <button type="button" onClick={() => act(a.id, "approve")} className="text-primary hover:underline">
                      Approve
                    </button>
                    <button type="button" onClick={() => act(a.id, "reject")} className="text-destructive hover:underline">
                      Reject
                    </button>
                  </>
                ) : null}
                {a.status === "REQUESTED" || a.status === "ACTIVE" ? (
                  <button type="button" onClick={() => act(a.id, "end")} className="text-destructive hover:underline">
                    End
                  </button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      {error ? <p className="mt-2 text-sm font-semibold text-destructive">{error}</p> : null}
    </>
  );
}

// Codes (active + retired), totals and recent claim outcomes for this partner; reissue retires the active code.
function ReferralCodeCard({ partnerId, approved }: { partnerId: string; approved: boolean }) {
  const [data, setData] = useState<PartnerReferralSummary | null>(null);
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    adminReferralsApi
      .partner(partnerId)
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "Couldn't load referral details"));
  }, [partnerId]);

  async function reissue() {
    if (reason.trim().length < 3) {
      setError("Please give a reason");
      return;
    }
    setError("");
    try {
      setData(await adminReferralsApi.reissue(partnerId, reason.trim()));
      setOpen(false);
      setReason("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't issue a new code");
    }
  }

  if (!data) return <p className="text-sm text-muted-foreground">{error || "Loading…"}</p>;
  const active = data.codes.find((c) => !c.retiredAt);
  const referred = (data.referredPatients.ACTIVE ?? 0) + (data.referredPatients.DISPUTED ?? 0);
  return (
    <div className="space-y-3 text-sm">
      {active ? (
        <p>
          Active code <span className="font-mono font-bold">{active.code}</span> · issued {fmt(active.issuedAt)} ·{" "}
          <a href={active.link} target="_blank" rel="noreferrer" className="font-semibold text-primary hover:underline">
            link
          </a>
        </p>
      ) : (
        <p className="text-muted-foreground">No code issued yet — it is created the first time the partner opens their referral kit.</p>
      )}
      <p className="text-muted-foreground">
        {referred} referred patient(s) · {data.attributedBookings} attributed booking(s)
        {data.referredPatients.REVOKED ? ` · ${data.referredPatients.REVOKED} revoked` : ""}
      </p>
      {Object.keys(data.attemptsLast30Days).length > 0 ? (
        <p className="text-xs text-muted-foreground">
          Last 30 days:{" "}
          {Object.entries(data.attemptsLast30Days)
            .map(([k, n]) => `${ATTEMPT_LABELS[k as keyof typeof ATTEMPT_LABELS]} ${n}`)
            .join(" · ")}
        </p>
      ) : null}
      {data.codes.some((c) => c.retiredAt) ? (
        <p className="text-xs text-muted-foreground">
          Retired: {data.codes.filter((c) => c.retiredAt).map((c) => `${c.code} (${c.retiredReason ?? "no reason"})`).join(", ")}
        </p>
      ) : null}
      {approved ? (
        open ? (
          <div className="space-y-2">
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              placeholder="Why replace the code? (the old link and printed QR codes stop working)"
              className="w-full rounded-lg border border-border bg-muted p-3 text-sm focus:outline-none"
            />
            <div className="flex items-center gap-2">
              <ActionButton size="sm" variant="primary" onClick={reissue}>
                Issue new code
              </ActionButton>
              <button type="button" onClick={() => setOpen(false)} className="text-sm font-semibold text-muted-foreground hover:underline">
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setOpen(true)} className="text-xs font-bold text-primary hover:underline">
            Replace code…
          </button>
        )
      ) : null}
      {error ? <p className="text-xs font-semibold text-destructive">{error}</p> : null}
      <Link to="/admin/referrals" className="inline-block text-xs font-bold text-primary hover:underline">
        Open referrals →
      </Link>
    </div>
  );
}
