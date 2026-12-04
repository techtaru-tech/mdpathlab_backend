import { createFileRoute } from "@tanstack/react-router";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { PhleboCommissionManager } from "@/components/admin/PhleboCommissionManager";
import { adminPhleboCommissionApi } from "@/lib/phlebo-commission-api";

export const Route = createFileRoute("/admin/phlebo-commission")({
  head: () => ({ meta: [{ title: "Phlebo Commission — MD Path Lab Admin" }, { name: "robots", content: "noindex" }] }),
  component: AdminPhleboCommissionPage,
});

function AdminPhleboCommissionPage() {
  return (
    <AdminLayout activePath="/admin/phlebo-commission">
      <AdminPageHeader
        title="Phlebo Commission"
        description="Commission on the extra tests phlebotomists add at the patient's door. Labs manage their own phlebotomists; you can see and change everything here."
      />
      <div className="mt-6">
        <PhleboCommissionManager api={adminPhleboCommissionApi} isAdmin />
      </div>
    </AdminLayout>
  );
}
