import { createFileRoute } from "@tanstack/react-router";
import { LabLayout } from "@/components/lab/LabLayout";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { PartnerWithdrawals } from "@/components/admin/PartnerWithdrawals";
import { labPartnersApi } from "@/lib/lab-partners-api";

export const Route = createFileRoute("/lab/partner-payouts")({
  head: () => ({ meta: [{ title: "Doctor Payouts — Lab Dashboard" }, { name: "robots", content: "noindex" }] }),
  component: LabPartnerPayoutsPage,
});

/** Withdrawal requests from this lab's doctors / clinics: the lab approves, transfers from its bank and records the UTR. */
function LabPartnerPayoutsPage() {
  return (
    <LabLayout activePath="/lab/partner-payouts">
      <AdminPageHeader
        title="Doctor Payouts"
        description="Withdrawal requests from your doctors and clinics. Approve, transfer the amount from your bank, then record the UTR here."
      />
      <div className="mt-6">
        <PartnerWithdrawals api={labPartnersApi} />
      </div>
    </LabLayout>
  );
}
