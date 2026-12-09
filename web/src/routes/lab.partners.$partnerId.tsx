import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { LabLayout } from "@/components/lab/LabLayout";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { PartnerMouCard } from "@/components/admin/PartnerMouCard";
import { ReferredPatientsCard } from "@/components/admin/ReferredPatientsCard";
import { PartnerDecisions, PartnerHistory, PartnerProfileCards, ReviewCard, fmtDateTime } from "@/components/admin/PartnerReview";
import { MonthlyStatement } from "@/components/partner/CommissionStatementView";
import type { AdminPartnerDetail } from "@/lib/admin-partners-api";
import { labPartnersApi } from "@/lib/lab-partners-api";
import { PARTNER_STATUS_LABELS, PARTNER_STATUS_TONES } from "@/lib/partner-api";

export const Route = createFileRoute("/lab/partners/$partnerId")({
  head: () => ({ meta: [{ title: "Doctor / Clinic — Lab Dashboard" }, { name: "robots", content: "noindex" }] }),
  component: LabPartnerDetailPage,
});

/** One of this lab's doctors / clinics: review the application, set the commission MOU, see the monthly statement. */
function LabPartnerDetailPage() {
  const { partnerId } = Route.useParams();
  const [partner, setPartner] = useState<AdminPartnerDetail | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    labPartnersApi
      .get(partnerId)
      .then(setPartner)
      .catch((err) => setError(err instanceof Error ? err.message : "Couldn't load this doctor / clinic"));
  }, [partnerId]);

  const isDoctor = partner?.type === "DOCTOR";
  return (
    <LabLayout activePath="/lab/partners">
      <Link to="/lab/partners" className="text-xs font-bold text-primary hover:underline">
        ← Doctors &amp; Clinics
      </Link>
      {error ? <p className="mt-4 text-sm font-semibold text-destructive">{error}</p> : null}
      {!partner ? (
        !error ? <p className="mt-4 text-sm text-muted-foreground">Loading…</p> : null
      ) : (
        <div className="mt-3 space-y-6">
          <AdminPageHeader
            title={partner.displayName || "(details not saved)"}
            description={`${isDoctor ? "Doctor" : "Clinic"} · +91 ${partner.phone}${partner.email ? ` · ${partner.email}` : ""} · registered ${fmtDateTime(partner.createdAt)}`}
            actions={<StatusBadge tone={PARTNER_STATUS_TONES[partner.status]}>{PARTNER_STATUS_LABELS[partner.status]}</StatusBadge>}
          />
          <PartnerDecisions partner={partner} decide={labPartnersApi.decide} onChange={setPartner} />
          <PartnerProfileCards partner={partner} />
          <ReviewCard title="Commission MOU">
            {partner.status === "APPROVED" || partner.status === "SUSPENDED" ? (
              <PartnerMouCard partnerId={partner.id} api={labPartnersApi} />
            ) : (
              <p className="text-sm text-muted-foreground">Approve the application first, then set the commission rates here.</p>
            )}
          </ReviewCard>
          {partner.status === "APPROVED" || partner.status === "SUSPENDED" ? (
            <MonthlyStatement load={(month) => labPartnersApi.statement(partner.id, month)} />
          ) : null}
          <ReviewCard title="Referred patients (QR / link)">
            <ReferredPatientsCard load={() => labPartnersApi.patients(partner.id)} setEnabled={labPartnersApi.setPatientEnabled} />
          </ReviewCard>
          <PartnerHistory partner={partner} />
        </div>
      )}
    </LabLayout>
  );
}
