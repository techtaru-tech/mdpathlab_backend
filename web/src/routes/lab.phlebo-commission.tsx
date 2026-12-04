import { createFileRoute } from "@tanstack/react-router";
import { LabLayout } from "@/components/lab/LabLayout";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { PhleboCommissionManager } from "@/components/admin/PhleboCommissionManager";
import { labPhleboCommissionApi } from "@/lib/phlebo-commission-api";

export const Route = createFileRoute("/lab/phlebo-commission")({
  head: () => ({ meta: [{ title: "Phlebo Commission — Lab Dashboard" }, { name: "robots", content: "noindex" }] }),
  component: LabPhleboCommissionPage,
});

function LabPhleboCommissionPage() {
  return (
    <LabLayout activePath="/lab/phlebo-commission">
      <AdminPageHeader
        title="Phlebo Commission"
        description="Your phlebotomists earn a % on the extra tests they add at the patient's door. Set the rates, see what each has earned and pay their withdrawals."
      />
      <div className="mt-6">
        <PhleboCommissionManager api={labPhleboCommissionApi} />
      </div>
    </LabLayout>
  );
}
